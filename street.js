// A post can cover a stretch of street instead of one spot: tap one end, any bends, then the other. Up to 500 m,
// and everyone whose alert area touches any part of it is told (supabase/m11.sql).
// The line geometry and the heat along it are in app.js, which needs them as soon as posts arrive.

// ---------- tracing on the map ----------
function drawStreet(){
  if (STREET.line){ STREET.line.setMap(null); STREET.line = null; }
  const pts = STREET.points, len = Math.min(STREET_MAX, Math.round(pathLength(pts)));
  if (pts.length){
    const shown = pts.length > 1 ? pts : [pts[0], [pts[0][0] + 1e-7, pts[0][1]]];   // so that one tap shows a dot
    const dot = {path:'M-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0', scale:7, fillColor:'#fff', fillOpacity:1, strokeColor:'#0a84ff', strokeWeight:3};
    STREET.line = new google.maps.Polyline({map:theMap, path:shown.map(([lat, lng]) => ({lat, lng})), clickable:false, strokeColor:'#0a84ff', strokeWeight:6,
      icons:[{offset:'0%', icon:dot}, {offset:'100%', icon:dot}]});
  }
  $('#streetLen').textContent = len + ' m of ' + STREET_MAX + ' m';
  $('#streetUse').disabled = len < STREET_MIN;
  $('#streetUndo').disabled = !pts.length;
}
function tapStreet(lat, lng){
  if (!STREET.picking) return;
  if (!inUK(lat, lng)) return toast('SNITCH only covers the UK for now');
  const pts = STREET.points;
  if (pts.length){
    const last = pts[pts.length - 1], d = metresBetween(last, [lat, lng]), left = STREET_MAX - pathLength(pts);
    if (left < 1 || pts.length >= 30) return toast('That is as long as a street can be. Undo to change it');
    if (d > left){
      lat = last[0] + (lat - last[0]) * left / d; lng = last[1] + (lng - last[1]) * left / d;
      toast('Stopped at ' + STREET_MAX + ' m, the most a street can be');
    }
  }
  pts.push([lat, lng]);
  drawStreet();
}
function startStreet(){
  STREET.picking = true;
  STREET.points = STREET.path ? STREET.path.slice() : [];
  location.hash = 'explore';
  setTimeout(() => {
    if (!STREET.picking) return;
    if (!theMap){ STREET.picking = false; return toast('The map is not ready yet. Try again in a moment'); }
    closeSheet(); closeTimer(); closeCities(); endPick(); $('#mapOpts').hidden = true;
    touchedMap = true;
    if (!STREET.hooked){ theMap.addListener('click', e => { if (e.latLng) tapStreet(e.latLng.lat(), e.latLng.lng()); }); STREET.hooked = true; }
    $('#explore').classList.add('picking', 'tracing');
    $('#streetSheet').hidden = false;
    if (STREET.points.length) flyTo(...pathMiddle(STREET.points), 17);
    else if (theMap.getZoom() < 16) theMap.setZoom(17);
    drawStreet();
    $('#streetSheet').focus({preventScroll:true});
  }, 60);
}
function endStreet(){
  STREET.picking = false; STREET.points = [];
  if (STREET.line){ STREET.line.setMap(null); STREET.line = null; }
  $('#explore').classList.remove('picking', 'tracing');
  $('#streetSheet').hidden = true;
}

// ---------- the choice on the Submit page ----------
function paintWhere(){
  $$('#whereCard [data-where]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.where === 'street') === STREET.on));
  $('#streetBox').hidden = !STREET.on;
  $('#spotCard').hidden = STREET.on;
  $('#traceBtn').textContent = STREET.path ? Math.min(STREET_MAX, Math.round(pathLength(STREET.path))) + ' m marked. Change it' : 'Trace it on the map';
}
function resetStreet(){ STREET.on = false; STREET.path = null; $('#streetName').value = ''; paintWhere(); }
$$('#whereCard [data-where]').forEach(b => b.addEventListener('click', () => { STREET.on = b.dataset.where === 'street'; paintWhere(); }));
$('#traceBtn').addEventListener('click', startStreet);
$('#streetUndo').addEventListener('click', () => { STREET.points.pop(); drawStreet(); });
$('#streetUse').addEventListener('click', () => {
  STREET.path = STREET.points.map(([lat, lng]) => [+lat.toFixed(4), +lng.toFixed(4)]);
  endStreet(); paintWhere(); location.hash = 'submit';
});
$('#streetShut').addEventListener('click', () => { endStreet(); location.hash = 'submit'; });
addEventListener('keydown', e => { if (e.key === 'Escape' && STREET.picking) endStreet(); });
window.addEventListener('hashchange', () => { if (STREET.picking && location.hash !== '#explore') endStreet(); });
