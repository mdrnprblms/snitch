// Local preview: serves index.html with a stand-in for Google Maps (about 3 m per pixel, centred on Soho).
// Run: node dev/serve.js (add ?lat=51.52&lng=-0.1 to look elsewhere)   then open http://127.0.0.1:8766/#explore
// The real Google map only loads on the deployed domain (the key is restricted to it), so use this for layout and logic.
const http = require('http'), fs = require('fs');
const dir = require('path').join(__dirname, '..') + '/';
const stub = `<script>window.SNITCH_MAPS_KEY='stub';
const ap=document.head.append.bind(document.head);
document.head.append=n=>{if(!String(n.src).includes('maps.googleapis'))return ap(n);setTimeout(initMap,50)};
class LL{constructor(a,b){this.a=a;this.b=b}lat(){return this.a}lng(){return this.b}}
const Q=new URLSearchParams(location.search);
let Z=+Q.get("z")||16, CLAT=+Q.get("lat")||51.513, CLNG=+Q.get("lng")||-0.1332; // ?lat=&lng= recentres the stand-in map
const K=()=>Math.pow(2,16-Z);let el;const W=()=>el.clientWidth,H=()=>el.clientHeight;
const B=()=>({s:CLAT-H()*.000027*K()/2,n:CLAT+H()*.000027*K()/2,w:CLNG-W()*.000043*K()/2,e:CLNG+W()*.000043*K()/2});
const px=p=>({x:(p.b-B().w)/(.000043*K()),y:(B().n-p.a)/(.000027*K())});
window.google={maps:{LatLng:LL,Map:class{constructor(e){el=e;e.classList.add('gm-style');this.L=[]}addListener(n,f){if(n==="idle")this.L.push(f)}setZoom(z){Z=z;setTimeout(()=>this.L.forEach(f=>f()),30)}getZoom(){return Z}getCenter(){return new LL(CLAT,CLNG)}setCenter(c){CLAT=c.lat;CLNG=c.lng;setTimeout(()=>this.L.forEach(f=>f()),30)}panTo(c){this.setCenter(c)}setOptions(){}getBounds(){const b=B();return{getSouthWest:()=>new LL(b.s,b.w),getNorthEast:()=>new LL(b.n,b.e),getCenter:()=>new LL(CLAT,CLNG),contains:p=>p.lat>b.s&&p.lat<b.n&&p.lng>b.w&&p.lng<b.e}}},
TransitLayer:class{setMap(){}},Polyline:class{setMap(){}},OverlayView:class{static preventMapHitsFrom(){}getPanes(){return{overlayLayer:el,floatPane:el}}getProjection(){return{fromLatLngToDivPixel:px,fromLatLngToContainerPixel:px}}setMap(){this.onAdd();this.draw()}}}};</script>`;
const types = {".css":"text/css", ".js":"text/javascript", ".webp":"image/webp", ".html":"text/html; charset=utf-8", ".md":"text/plain", ".webmanifest":"application/manifest+json", ".png":"image/png"};
http.createServer((q, r) => {
  const path = decodeURIComponent(q.url.split("?")[0]);
  if (path === "/config.js") return r.end("");
  if (path === "/backend.js" && /[?&]mock=1/.test(q.headers.referer || "")) { r.setHeader("content-type", "text/javascript"); r.setHeader("cache-control", "no-store"); return r.end(fs.readFileSync(require("path").join(__dirname, "mock-backend.js"))); }
  const name = path === "/" ? "index.html" : path.slice(1);
  const file = require("path").join(dir, name);
  if (!file.startsWith(require("path").join(dir)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { r.statusCode = 404; return r.end("not found"); }
  const ext = require("path").extname(file);
  r.setHeader("content-type", types[ext] || "application/octet-stream"); r.setHeader("cache-control", "no-store");
  if (name === "index.html") { const allow = "'sha256-" + require("crypto").createHash("sha256").update(stub.slice(8, -9)).digest("base64") + "'";
    return r.end(fs.readFileSync(file, "utf8").replace("script-src 'self'", "script-src 'self' " + allow).replace("<script src=\"config.js\"></script>", stub)); }
  r.end(fs.readFileSync(file));
}).listen(+process.env.PORT || 8766, "127.0.0.1");
