/* Nirad Pipelines: read-only Enterprise reports. Plain ES5 SVG, using only the board bridge in window.NLD. */
(function () {
  "use strict";
  var N = window.NLD;
  if (!N) return;
  var $ = function (id) { return document.getElementById(id); };
  var NS = "http://www.w3.org/2000/svg";
  var S = { shown: false, gen: 0, owner: "", data: null, aSeries: null, bSeries: null, resizeTimer: null };

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function el(tag, cls, text, attrs) {
    var node = document.createElement(tag), key;
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    if (attrs) for (key in attrs) if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
    return node;
  }
  function svgEl(tag, cls, attrs) {
    var node = document.createElementNS(NS, tag), key;
    if (cls) node.setAttribute("class", cls);
    if (attrs) for (key in attrs) if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
    return node;
  }
  function pct(n, total) { return total ? Math.round(Number(n || 0) * 100 / total) + "%" : "0%"; }
  function plural(n, word, many) { return n + " " + (n === 1 ? word : (many || word + "s")); }
  function state(title, body) {
    var root = $("reportsState");
    clear(root); root.appendChild(el("div", "big", title));
    if (body) root.appendChild(el("div", null, body));
    root.style.display = ""; $("reportsContent").style.display = "none";
  }
  function legend(root, series) {
    var i, item, swatch;
    clear(root);
    for (i = 0; i < series.length; i++) {
      item = el("span"); swatch = el("i", "report-swatch");
      swatch.style.background = series[i].color; item.appendChild(swatch);
      item.appendChild(document.createTextNode(series[i].label)); root.appendChild(item);
    }
  }
  function tip(root) {
    var node = root.querySelector(".report-tip");
    if (!node) { node = el("div", "report-tip", null, { role: "tooltip" }); root.appendChild(node); }
    node.className = "report-tip"; clear(node); return node;
  }
  function fillTip(node, title, lines) {
    var i;
    clear(node); node.appendChild(el("b", null, title));
    for (i = 0; i < lines.length; i++) node.appendChild(el("span", null, lines[i]));
  }
  function showTip(root, node, title, lines, target) {
    var rootBox, targetBox, width, left, targetLeft, targetRight, leftSpace, rightSpace;
    fillTip(node, title, lines); node.style.maxWidth = ""; node.style.left = "8px"; node.className = "report-tip show";
    rootBox = root.getBoundingClientRect(); targetBox = target.getBoundingClientRect();
    width = node.offsetWidth; targetLeft = targetBox.left - rootBox.left; targetRight = targetBox.right - rootBox.left;
    rightSpace = root.clientWidth - targetRight - 16; leftSpace = targetLeft - 16;
    if (width <= rightSpace) left = targetRight + 8;
    else if (width <= leftSpace) left = targetLeft - width - 8;
    else if (rightSpace >= leftSpace) {
      node.style.maxWidth = Math.max(1, rightSpace) + "px"; left = targetRight + 8;
    } else {
      node.style.maxWidth = Math.max(1, leftSpace) + "px"; left = targetLeft - node.offsetWidth - 8;
    }
    node.style.left = Math.max(8, Math.min(root.clientWidth - node.offsetWidth - 8, left)) + "px";
    node.style.top = Math.max(0, targetBox.top - rootBox.top) + "px";
  }
  function hideTip(node) { node.className = "report-tip"; }
  function hideTips() {
    var nodes = document.querySelectorAll("#reportsView .report-tip"), i;
    for (i = 0; i < nodes.length; i++) hideTip(nodes[i]);
  }
  function touched(event) {
    var pipeline = $("pipelineChart"), funnel = $("funnelChart");
    if ((!pipeline || !pipeline.contains(event.target)) && (!funnel || !funnel.contains(event.target))) hideTips();
  }
  function shortLabel(label, narrow) {
    return narrow ? String(label).replace(/^Q([1-4]) FY(\d\d)-(\d\d)$/, "Q$1 $2-$3") : label;
  }
  function quarterLabelParts(label) {
    var match = /^Q([1-4]) FY(\d\d)-(\d\d)$/.exec(String(label));
    if (match) return ["Q" + match[1], match[2] + "-" + match[3]];
    return label === "Not set" ? ["Not", "set"] : null;
  }
  function quarterYearLine(text, pitch, fitPipeline) {
    var year = String(text), size = 11;
    if (fitPipeline && /^\d\d-\d\d$/.test(year) && pitch < year.length * 5.6 + 6) {
      year = "FY" + year.slice(3);
      if (pitch < year.length * 5.6 + 4) size = 9;
    }
    return { text: year, size: size };
  }
  function chart(root, rows, series, money) {
    var width, axisW = money ? 68 : 38, right = 8, bottom = 68, plotH = 210, gap = 2, inset = 8;
    var available, candidate, fittedBar, fallback, groupW, barW, plotW, svgW, base, height, plotTop, max = 0, ticks, scale;
    var i, j, value, y, x, h, rect, group, hit, label, tspan, nodeTip, svg, axisSvg, scroller, grid, text, line, chartHint;
    var narrow, fitPipeline, groupStart, gridStart, gridEnd, card, center, parts, twoLine, twoLineLabels, yearLine, minimumGroup;
    clear(root); root.style.height = "";
    card = root.parentNode.parentNode;
    chartHint = $(root.id + "Swipe"); if (chartHint) chartHint.style.display = "none";
    width = Math.max(1, Math.floor(root.clientWidth || (root.parentNode && root.parentNode.clientWidth) || 320));
    narrow = width <= 640;
    fitPipeline = money && width <= 600;
    for (i = 0; i < rows.length; i++) for (j = 0; j < series.length; j++) {
      value = Number(rows[i][series[j].key]) || 0; if (value > max) max = value;
    }
    ticks = N.reportTicks(max, money); scale = ticks[ticks.length - 1];
    available = width - axisW - right;
    candidate = available / rows.length;
    minimumGroup = narrow ? 42 : 0;
    fittedBar = (candidate - inset - gap * (series.length - 1)) / series.length;
    fallback = fittedBar < 6 || (!fitPipeline && candidate < minimumGroup);
    groupW = fallback ? Math.max(series.length * 6 + gap * (series.length - 1) + inset, minimumGroup) : candidate;
    twoLineLabels = narrow && (fitPipeline || groupW >= 30); bottom = twoLineLabels ? 44 : 30;
    barW = fallback ? 6 : Math.min(18, fittedBar);
    plotW = fallback ? groupW * rows.length : available;
    svgW = fallback ? plotW + right : width;
    nodeTip = tip(card); plotTop = 16;
    base = plotTop + plotH; height = base + bottom;
    svg = svgEl("svg", "report-svg", { viewBox: "0 0 " + svgW + " " + height, width: svgW, height: height, role: "img",
      "aria-label": money ? "Pipeline values by close quarter, in rupees" : "Enquiries and conversion stages by arrival quarter" });
    if (fallback) {
      axisSvg = svgEl("svg", "report-fixed-axis", { viewBox: "0 0 " + axisW + " " + height, width: axisW, height: height, "aria-hidden": "true" });
      scroller = el("div", "report-plot-scroll");
      scroller.style.marginLeft = axisW + "px"; scroller.style.width = Math.max(1, width - axisW) + "px";
      svg.style.width = svgW + "px"; scroller.appendChild(svg); root.appendChild(axisSvg); root.appendChild(scroller);
      root.style.height = height + "px"; gridStart = 0; gridEnd = plotW;
    } else {
      root.appendChild(svg); gridStart = axisW; gridEnd = width - right;
    }
    for (i = 0; i < ticks.length; i++) {
      value = ticks[i]; y = base - value / scale * plotH;
      grid = svgEl("line", "report-grid", { x1: gridStart, y1: y, x2: gridEnd, y2: y }); svg.insertBefore(grid, svg.firstChild);
      text = svgEl("text", "report-axis-label", { x: axisW - 8, y: y + 4, "text-anchor": "end" });
      text.textContent = money ? N.dealInrShort(value) : String(value);
      (fallback ? axisSvg : svg).appendChild(text);
    }
    line = svgEl("line", "report-axis", { x1: fallback ? axisW - 1 : axisW, y1: plotTop,
      x2: fallback ? axisW - 1 : axisW, y2: base });
    (fallback ? axisSvg : svg).appendChild(line);
    for (i = 0; i < rows.length; i++) {
      group = svgEl("g", "report-column", { tabindex: "0", role: "button", "aria-label": series[0].aria(rows[i]) });
      groupStart = (fallback ? 0 : axisW) + i * groupW;
      x = groupStart + (groupW - (barW * series.length + gap * (series.length - 1))) / 2;
      for (j = 0; j < series.length; j++) {
        value = Number(rows[i][series[j].key]) || 0; h = value / scale * plotH;
        rect = svgEl("rect", null, { x: x + j * (barW + gap), y: base - h, width: barW, height: h,
          rx: "4", ry: "4", fill: series[j].color }); group.appendChild(rect);
      }
      hit = svgEl("rect", "report-hit", { x: groupStart + 1, y: plotTop, width: groupW - 2, height: plotH }); group.appendChild(hit);
      center = groupStart + groupW / 2; parts = narrow ? quarterLabelParts(rows[i].label) : null; twoLine = !!(parts && twoLineLabels);
      label = svgEl("text", "report-x-label", { x: center, y: base + 20, "text-anchor": narrow && parts && !twoLine ? "end" : "middle" });
      if (twoLine) {
        tspan = svgEl("tspan", null, { x: center, dy: "0" }); tspan.textContent = parts[0]; label.appendChild(tspan);
        yearLine = quarterYearLine(parts[1], groupW, fitPipeline);
        tspan = svgEl("tspan", null, { x: center, dy: "14" }); tspan.textContent = yearLine.text;
        if (yearLine.size < 11) tspan.style.fontSize = yearLine.size + "px"; label.appendChild(tspan);
      } else {
        label.textContent = shortLabel(rows[i].label, narrow);
        if (narrow && parts) label.setAttribute("transform", "rotate(-50 " + center + " " + (base + 20) + ")");
      }
      if (fitPipeline && groupW < 40 && (rows[i].label === "Earlier" || rows[i].label === "Later")) label.style.fontSize = "10px";
      group.appendChild(label);
      (function (bucket, target, anchor) {
        function open() { hideTips(); showTip(card, nodeTip, bucket.label, series[0].tip(bucket), anchor); }
        target.addEventListener("mouseenter", open);
        target.addEventListener("mouseleave", function () { if (document.activeElement !== target) hideTip(nodeTip); });
        target.addEventListener("focus", open);
        target.addEventListener("blur", function () { hideTip(nodeTip); });
        target.addEventListener("click", function (event) { event.stopPropagation(); open(); });
        target.addEventListener("keydown", function (event) {
          if (event.key === "Enter") { event.preventDefault(); open(); }
          else if (event.key === "Escape") { event.preventDefault(); hideTip(nodeTip); target.blur(); }
        });
      }(rows[i], group, hit));
      svg.appendChild(group);
    }
    if (fallback) {
      scroller.scrollLeft = 0;
      if (chartHint && scroller.scrollWidth > scroller.clientWidth + 1) {
        chartHint.textContent = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? "Swipe for more →" : "Scroll for more →";
        chartHint.style.display = "block";
      }
    }
  }
  function cell(row, text) { row.appendChild(el("td", null, text)); }
  function pipelineTable(rows) {
    var body = $("pipelineReportBody"), i, tr, b;
    clear(body);
    for (i = 0; i < rows.length; i++) {
      b = rows[i]; tr = el("tr");
      cell(tr, b.label); cell(tr, b.open_count); cell(tr, N.dealInrFull(b.open_value)); cell(tr, N.dealInrFull(b.weighted));
      cell(tr, b.won_count); cell(tr, N.dealInrFull(b.won_value)); cell(tr, b.won_no_value); cell(tr, b.open_no_value); cell(tr, b.open_no_pct); body.appendChild(tr);
    }
  }
  function funnelTable(rows) {
    var body = $("funnelReportBody"), i, tr, b;
    clear(body);
    for (i = 0; i < rows.length; i++) {
      b = rows[i]; tr = el("tr");
      cell(tr, b.label); cell(tr, b.enquiries); cell(tr, b.deals + " (" + pct(b.deals, b.enquiries) + ")"); cell(tr, b.joined_existing);
      cell(tr, b.demo_or_won + " (" + pct(b.demo_or_won, b.deals) + ")");
      cell(tr, b.won_count + " · " + N.dealInrFull(b.won_value) + (b.won_no_value ? " · " + b.won_no_value + " with no value" : ""));
      cell(tr, b.lost_count); cell(tr, b.open_count); cell(tr, b.disqualified); cell(tr, b.inbox_lost); cell(tr, b.in_inbox);
      cell(tr, b.closed_other); cell(tr, b.direct_deals); body.appendChild(tr);
    }
  }
  function updateSwipe() {
    var pairs = [["pipelineTableScroll", "pipelineSwipe"], ["funnelTableScroll", "funnelSwipe"]], i, box, hint;
    hint = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? "Swipe for more columns →" : "Scroll for more columns →";
    for (i = 0; i < pairs.length; i++) {
      box = $(pairs[i][0]); $(pairs[i][1]).textContent = hint;
      $(pairs[i][1]).style.display = box.scrollWidth > box.clientWidth + 1 ? "block" : "none";
    }
  }
  function owners(names, selected) {
    var select = $("reportOwner"), i, option;
    clear(select); select.appendChild(el("option", null, "All", { value: "" }));
    for (i = 0; i < names.length; i++) { option = el("option", null, names[i], { value: names[i] }); select.appendChild(option); }
    select.value = selected || ""; S.owner = select.value;
  }
  function empty(d) {
    var i, b;
    for (i = 0; i < d.pipeline.length; i++) {
      b = d.pipeline[i]; if (b.open_count || b.open_value || b.weighted || b.won_count || b.won_value || b.won_no_value || b.open_no_value || b.open_no_pct) return false;
    }
    for (i = 0; i < d.funnel.length; i++) {
      b = d.funnel[i];
      if (b.enquiries || b.deals || b.joined_existing || b.demo_or_won || b.won_count || b.won_value || b.won_no_value || b.lost_count || b.open_count ||
          b.disqualified || b.inbox_lost || b.in_inbox || b.closed_other || b.direct_deals) return false;
    }
    return true;
  }
  function drawCharts() {
    if (!S.shown || !S.data) return;
    chart($("pipelineChart"), S.data.pipeline, S.aSeries, true);
    chart($("funnelChart"), S.data.funnel, S.bSeries, false);
  }
  function render(d) {
    var aSeries, bSeries, noHistory = 0, i, note;
    owners(d.owners || [], d.owner || "");
    if (empty(d)) { S.data = null; state("No data yet", "Reports will fill as enquiries and deals are added."); return; }
    $("reportsState").style.display = "none"; $("reportsContent").style.display = "";
    aSeries = [
      { key: "open_value", label: "Open value", color: "var(--viz-1)" },
      { key: "weighted", label: "Weighted", color: "var(--viz-2)" },
      { key: "won_value", label: "Won", color: "var(--viz-3)" }
    ];
    aSeries[0].aria = function (b) { return b.label + ": open " + N.dealInrFull(b.open_value) + ", weighted " + N.dealInrFull(b.weighted) + ", won " + N.dealInrFull(b.won_value); };
    aSeries[0].tip = function (b) { return ["Open value: " + N.dealInrFull(b.open_value) + " · " + plural(b.open_count, "deal"),
      "Weighted: " + N.dealInrFull(b.weighted) + " · " + plural(b.open_count, "open deal"),
      "Won: " + N.dealInrFull(b.won_value) + " · " + plural(b.won_count, "deal") + (b.won_no_value ? " · " + b.won_no_value + " with no value" : "")]; };
    bSeries = [
      { key: "enquiries", label: "Enquiries", color: "var(--viz-seq-1)" },
      { key: "deals", label: "Became a deal", color: "var(--viz-seq-2)" },
      { key: "demo_or_won", label: "Reached Demo/Proposal or won", color: "var(--viz-seq-3)" },
      { key: "won_count", label: "Won", color: "var(--viz-seq-4)" }
    ];
    bSeries[0].aria = function (b) { return b.label + ": " + plural(b.enquiries, "enquiry", "enquiries") + ", " + b.deals + (b.deals === 1 ? " became a deal, " : " became deals, ") + b.demo_or_won + " reached Demo/Proposal or won, " + b.won_count + " won"; };
    bSeries[0].tip = function (b) { return ["Enquiries: " + b.enquiries + " · " + pct(b.enquiries, b.enquiries) + " of enquiries",
      "Became a deal: " + b.deals + " · " + pct(b.deals, b.enquiries) + " of enquiries",
      "Reached Demo/Proposal or won: " + b.demo_or_won + " · " + pct(b.demo_or_won, b.deals) + " of deals",
      "Won: " + b.won_count + " · " + pct(b.won_count, b.deals) + " of deals" + (b.won_no_value ? " · " + b.won_no_value + " with no value" : "")]; };
    S.data = d; S.aSeries = aSeries; S.bSeries = bSeries;
    legend($("pipelineLegend"), aSeries); legend($("funnelLegend"), bSeries);
    drawCharts(); pipelineTable(d.pipeline); funnelTable(d.funnel);
    if (N.state.oppLive && !$("reportTestNote")) $("reportsContent").appendChild(el("div", "hint", "Test leads aren't counted in Reports.", { id: "reportTestNote" }));
    for (i = 0; i < d.funnel.length; i++) noHistory += Number(d.funnel[i].no_history_lost) || 0;
    note = $("reportCutoverNote");
    if (noHistory) {
      note.textContent = noHistory + " deals carried over at the 11 Dec switch are Lost with no recorded Demo/Proposal; they may have reached it.";
      note.style.display = "";
    } else { note.textContent = ""; note.style.display = "none"; }
    setTimeout(updateSwipe, 0);
  }
  function load() {
    var gen = ++S.gen;
    S.data = null; state("Loading…", "");
    N.rpc("ld_reports", { session: N.state.session, owner: S.owner }).then(function (d) {
      if (!S.shown || gen !== S.gen) return;
      if (d.live === false) { owners([], ""); state("Reports start once the board has switched to customers and deals.", ""); return; }
      render(d);
    }, function () {
      if (!S.shown || gen !== S.gen) return;
      state("Couldn’t load reports", "Try opening Reports again.");
    });
  }
  function resized() {
    if (!S.shown || !S.data || S.resizeTimer) return;
    S.resizeTimer = setTimeout(function () {
      S.resizeTimer = null;
      if (S.shown && S.data) { drawCharts(); updateSwipe(); }
    }, 120);
  }
  $("reportOwner").addEventListener("change", function () { S.owner = this.value; load(); });
  document.addEventListener("scroll", hideTips, true);
  window.addEventListener("scroll", hideTips);
  document.addEventListener("touchstart", touched);
  window.addEventListener("resize", resized);
  window.REPORTS = {
    show: function () { if (S.shown) return; S.shown = true; $("reportsView").style.display = ""; load(); },
    hide: function () { S.shown = false; S.gen++; S.data = null; $("reportsView").style.display = "none"; }
  };
  if (N.view && N.view() === "reports") window.REPORTS.show();
}());
