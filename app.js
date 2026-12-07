const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const mk = (tag, cls, text) => Object.assign(document.createElement(tag), {className:cls || '', textContent:text || ''});
// everything you do in the demo (balance, saved bubbles, your own snitches) lives in this browser only
const store = {balance:24, saved:[], mine:[], buys:[], acts:[], done:[], alerts:{busy:true, replies:true, price:false}, prefs:{soft:false, noring:false}};
try { Object.assign(store, JSON.parse(localStorage.getItem('snitchState') || '{}')); } catch (e) {}
const persist = () => { try { localStorage.setItem('snitchState', JSON.stringify(store)); } catch (e) {} };
// demo data (made-up bubbles and Ring streets) is on unless switched off in Map options; off shows only real posts
const DEMO_ALLOWED = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || /[?&]demo=1\b/.test(location.search);
const DEMO = DEMO_ALLOWED && store.prefs.demo !== false;
// the made-up wallet balance is sample data too
if (!DEMO_ALLOWED && store.balance === 24 && !store.acts.length) store.balance = 0;
const money = v => (v < 0 ? '-' : '') + '£' + Math.abs(v).toFixed(2);
const logAct = (text, amt) => { store.acts.unshift({text, amt, at:Date.now()}); store.acts.length = Math.min(store.acts.length, 50); persist(); };

// Illustrative model of how often petty crime happens in each hour (00 to 23). Not real data.
const DAY   = [.22,.16,.12,.09,.07,.08,.13,.24,.40,.52,.64,.76,.88,.92,.95,1,.98,.94,.84,.70,.56,.46,.36,.28];
const NIGHT = [.85,.70,.52,.36,.22,.13,.11,.14,.20,.25,.30,.36,.44,.46,.48,.54,.62,.72,.80,.86,.92,.96,1,.97];
const CITY  = DAY.map((v,i) => v*.65 + NIGHT[i]*.35);

const LONDON = {south:51.38, north:51.62, west:-0.35, east:0.12};
const UK = {south:49.9, north:60.9, west:-8.3, east:1.9};
// London plus the UK's other big cities: each gets its own patch of hotspots (all made up)
const CITIES = [
  {name:'London', lat:51.513, lng:-0.134, box:LONDON},
  {name:'Manchester', lat:53.481, lng:-2.243}, {name:'Birmingham', lat:52.480, lng:-1.898}, {name:'Edinburgh', lat:55.953, lng:-3.189},
  {name:'Glasgow', lat:55.861, lng:-4.251}, {name:'Liverpool', lat:53.408, lng:-2.991}, {name:'Leeds', lat:53.800, lng:-1.549},
  {name:'Bristol', lat:51.454, lng:-2.588}, {name:'Newcastle', lat:54.978, lng:-1.617}, {name:'Sheffield', lat:53.381, lng:-1.470},
  {name:'Cardiff', lat:51.481, lng:-3.179}, {name:'Nottingham', lat:52.954, lng:-1.150}, {name:'Brighton', lat:50.822, lng:-0.137},
  {name:'Belfast', lat:54.597, lng:-5.930}, {name:'Oxford', lat:51.752, lng:-1.258}, {name:'Cambridge', lat:52.205, lng:0.119}
];
CITIES.forEach(c => { c.box ||= {south:c.lat-.04, north:c.lat+.04, west:c.lng-.065, east:c.lng+.065}; });
const inUK = (lat, lng) => lat > UK.south && lat < UK.north && lng > UK.west && lng < UK.east;
const cityAt = (lat, lng) => CITIES.reduce((best, c) => {
  const d = Math.hypot(lat - c.lat, (lng - c.lng)*.62);
  return d < best.d ? {c, d} : best;
}, {c:CITIES[0], d:1e9}).c;
// Busier town centres [lat, lng]; spots are a little more likely near them
const CENTRES = [[51.513,-0.134],[51.515,-0.176],[51.539,-0.143],[51.531,-0.123],[51.517,-0.082],[51.527,-0.078],
  [51.546,-0.055],[51.542,-0.003],[51.505,-0.019],[51.503,-0.113],[51.474,-0.069],[51.462,-0.115],[51.462,-0.168],
  [51.492,-0.223],[51.505,-0.224],[51.509,-0.196],[51.565,-0.106],[51.582,-0.099],[51.462,-0.010],[51.422,-0.208],
  [51.461,-0.303],[51.513,-0.304],[51.556,-0.282],[51.590,-0.017],[51.559,0.071],[51.406,0.015],[51.427,-0.128]];

CITIES.slice(1).forEach(c => CENTRES.push([c.lat, c.lng], [c.lat + .004, c.lng + .008], [c.lat - .006, c.lng - .007]));

// Made-up bubble stories for the demo: [headline, detail]
const REQUESTS = [
  ['Is my girlfriend really out with her friends at this bar?', 'She said "quiet one with the girls". A 10 second video please.'],
  ['Is this shop really open 24 hours?', 'The sign says yes. I have been burned before.'],
  ['Does this M&S have any cornflake cookies left?', 'Or have they sold out already? This is urgent.'],
  ['How long is the queue for the new bakery?', 'If it is past the corner I am staying in bed.'],
  ['Is the pub garden actually sunny right now?', 'Photo of the tables please. Bonus for a free one.'],
  ['Has my ex really joined that gym?', 'Asking for completely normal reasons.'],
  ['Is the busker still doing Wonderwall?', 'I need to know before I walk past.'],
  ['Is my car still where I left it?', 'Silver hatchback, one wing mirror, lots of hope.'],
  ['Are the Christmas lights on yet?', 'Not travelling across town for a dark street.'],
  ['Is there a free table by the window?', 'First date. I would like to look like I planned it.'],
  ['Did the fox come back to the bins?', 'I am emotionally invested. Video if you can.'],
  ['Is the cash machine working?', 'The last three were not. Morale is low.']
];
const MEETS = [
  ['To the person with the red umbrella at Waterloo', 'We dodged the same puddle and laughed. Message me a selfie so I know it is you.'],
  ['Blue bobble hat, Borough Market, 12:40', 'You let me have the last pastry. I owe you a coffee. Send a selfie to confirm.'],
  ['Cyclist who waved at the bus stop', 'Yellow helmet, excellent grin. Say hi with a selfie.'],
  ['We both reached for the last oat milk', 'Soho Tesco Metro. You said "after you". Send a selfie and I will believe you.'],
  ['Violinist on the Northern line', 'You smiled at me during the slow part. Message me with a selfie.'],
  ['Person who held the lift at the Barbican', 'I was carrying far too many plants. Send a selfie so I know it is you.'],
  ['Spaniel on Hampstead Heath', 'Your dog stole my sandwich and my heart. Owner, send a selfie.'],
  ['Open mic, clapping louder than anyone', 'I was in the green jumper. Send a selfie to confirm.'],
  ['Brick Lane bagel queue', 'We argued about salt beef and I lost. Rematch? Selfie first.'],
  ['Top deck of the 38 to Hackney', 'You lent me your umbrella and I still have it. Send a selfie to claim it.'],
  ['Camden Lock, you dropped a glove', 'I kept it. Message me a selfie and describe the glove.'],
  ['The bench by the Serpentine', 'We shared a bench and no words. Let us fix that. Selfie to confirm.']
];
const SALES = [
  ['Just witnessed a phone snatching', 'Footage for your crime report. Moped plate partly visible.'],
  ['Be in this Wetherspoons: alibi photo', 'A pint, a sticky table and the time on the wall.'],
  ['Man walking a very small pig', 'You will not believe it without the video.'],
  ['Bus clipped a parked car', 'Clear view of both, useful for an insurance claim.'],
  ['Proposal outside the theatre', 'Is this you? I got the whole thing.'],
  ['Seagull steals an entire kebab', 'Full robbery, start to finish, in slow motion.'],
  ['Street magician drops all the cards', 'The trick is ruined. The footage is perfect.'],
  ['Queue for the pop-up right now', 'Fresh video so you can decide whether to bother.'],
  ['Bike thief caught on camera', 'For the owner of the red bike by the railings.'],
  ['Celebrity lookalike buying crisps', 'Could be them. Could be their cousin. You decide.'],
  ['Fire engines on the high street', 'Photos of what is going on and which road is shut.'],
  ['Your mate fell asleep on the bench', 'He is fine. The photo is priceless.']
];

// Seeded so the same places light up for every visitor
let seed = 7;
const rand = () => (seed = seed * 48271 % 2147483647) / 2147483647;
const RINGS_ASK = [
  ['Ring footage of the street, 01:00 to 03:00', 'Someone tried my car door last night. Any doorbell camera facing the road would help.'],
  ['Parcel stolen from a porch', 'Looking for doorbell footage along the whole street around 14:00 yesterday.'],
  ['Hit and run on the corner', 'Wing mirror and a lot of swearing. Any camera that caught the car, please.'],
  ['Who keeps leaving the bins in the road?', 'A neighbourhood mystery. Doorbell footage from Tuesday night welcome.'],
  ['Fox or burglar? Need footage', 'Something knocked over the recycling at 03:15. Ring owners, help.'],
  ['Lost cat: any Ring sightings?', 'Ginger, answers to nothing. Last seen heading down this street.'],
  ['Delivery says delivered, I say no', 'Need doorbell footage of my doorstep, 11:00 to 13:00.'],
  ['Bike stolen from a front garden', 'Any doorbell camera pointing at the road on Saturday evening.'],
  ['Who parked across my drive?', 'Neighbours with Ring cameras, I would owe you a coffee.'],
  ['Alleged ghost on the porch', 'Footage from last night at 03:33 needed. For research.'],
  ['Skip left in the road, who put it there?', 'The council is asking. Footage from Friday would settle it.'],
  ['Same parcel thief, different street?', 'Looking for the same hoodie on this street between 09:00 and 12:00.']
];
const RINGS_SALE = [
  ['Ring: car break-in caught on camera', 'Two people, a hoodie, 90 seconds. Good for a police report.'],
  ['Ring: catalytic converter theft', 'Clear footage of the van and the thieves. Reference number ready.'],
  ['Ring: wing mirror hit and run', 'Number plate visible. Yours if it was your car.'],
  ['Ring: parcel thief at 14:12', 'Walks up, takes it, strolls off. Whistling.'],
  ['Ring: fox robs a pizza box', 'Full heist. No pizza survived.'],
  ['Ring: bike stolen from the front garden', 'Clear footage of the bike and a partial face.'],
  ['Ring: a van scrapes the wall', 'Slow, painful and completely on camera.'],
  ['Ring: someone tried every car door', 'Walks the whole street, seven cars, 02:40. Useful for insurance.'],
  ['Ring: the 03:33 ghost, explained', 'It was a moth. Brilliant footage though.'],
  ['Ring: delivery driver does a flip', 'Unharmed and unbothered. Please be kind.'],
  ['Ring: Amazon van reverses into a bin', 'Bin lost. Dignity lost. Footage kept.'],
  ['Ring: the whole street, Friday night', 'Eleven doorbells, one long evening. Available as a bundle.']
];

const BROAD_ASK = [
  ['A street band playing Oasis, somewhere near here', 'Heard it, did not see it. Any footage from this area this afternoon?'],
  ['Which pub around here has the match on?', 'Anywhere in this area with a big screen and a free seat. Photos welcome.'],
  ['Anyone seen a runaway pigeon in this area?', 'White, one foot, possibly named Gerald. Last seen heading this way.'],
  ['Is the whole area gridlocked right now?', 'Footage of traffic anywhere around here before I leave the house.'],
  ['Where did the fireworks come from?', 'Somewhere in this neighbourhood, about 21:00. Any video that shows the sky.'],
  ['Is the high street still flooded?', 'Somewhere around here the road was under water. Photos please.'],
  ['Anyone filming the sunset around here?', 'The best view anywhere in this area. There is a tip for a good one.'],
  ['Where is the farmers market today?', 'Somewhere around here, I am told. A quick video of the stalls will do.']
];
const BROAD_SALE = [
  ['Dashcam: a car cuts in somewhere around here', 'I know roughly the area and the time, not the exact spot. Useful for a claim.'],
  ['Drone shots of the whole neighbourhood', 'Golden hour, entirely over this area. Yours for a small fee.'],
  ['Bus clips of the high street and beyond', 'A slow ride through this area at rush hour, filmed from the top deck.'],
  ['Marathon crowd, somewhere along here', 'Hundreds of people, one banner. Exact spot unclear.'],
  ['A very loud parade, location approximate', 'Heard it for an hour across the area. Video included.'],
  ['Street party: roughly this neighbourhood', 'Bunting, a bouncy castle and a long speech. Good for a keepsake.'],
  ['Cyclist head-cam of the area', 'A full loop of this neighbourhood at dusk. One close call.'],
  ['Whole-area timelapse, clouds to sunset', 'Shot from a roof somewhere around here. No people, only weather.']
];

// how busy the area is: a little higher near town centres
const nearness = (lat, lng) => Math.max(...CENTRES.map(c => Math.exp(-(((lat-c[0])/.009)**2 + ((lng-c[1])/.014)**2))));

// what a bubble is: wanted or for sale, paid or free, ordinary or Ring
function describe(p, ring, broad){
  const mixed = Math.abs(Math.sin((p.id + 1) * 12.9898) * 43758.5453) % 1;
  p.meet = !ring && !broad && Math.abs(Math.sin((p.id + 1) * 78.233) * 12543.5453) % 1 < .2;                 // free meet-cutes
  p.gift = !p.meet && Math.abs(Math.sin((p.id + 1) * 39.346) * 24634.6345) % 1 < (ring ? .15 : .25); // free footage and free favours
  p.free = p.meet || p.gift;
  p.sale = mixed < .5;
  p.price = p.free ? 0 : 5 + (p.id * 37) % 56;       // made-up price, £5 to £60
  const list = ring ? (p.sale ? RINGS_SALE : RINGS_ASK) : broad ? (p.sale ? BROAD_SALE : BROAD_ASK) : p.meet ? MEETS : p.sale ? SALES : REQUESTS;
  p.story = list[Math.floor(mixed * 9973) % list.length];
}

// Seeded so the same places light up for every visitor
const SPOTS = [];
const STREETS = {};   // real road centrelines for the Ring streaks, filled in below
// Ring streets that follow real roads (OpenStreetMap main roads, snapped once offline): id -> [lat, lng, then steps], in 1e-5 degrees
for (const id in STREETS_PACKED){
  const a = STREETS_PACKED[id]; let la = a[0], ln = a[1];
  const pts = [[la/1e5, ln/1e5]];
  for (let i = 2; i < a.length; i += 2){ la += a[i]; ln += a[i+1]; pts.push([la/1e5, ln/1e5]); }
  STREETS[id] = pts;
}
let n = 0;
function seedArea(B, scale){
for (let lat = B.south; lat < B.north; lat += .003)
  for (let lng = B.west; lng < B.east; lng += .0048){
    n++;
    if ((n * .6180339887) % 1 >= .35*scale) continue;   // a hotspot only exists where there is a bubble
    const p = {id:SPOTS.length, lat:lat + (rand()-.5)*.0026, lng:lng + (rand()-.5)*.0042, bubble:true};
    p.chance = .22 + .16*nearness(p.lat, p.lng);     // how readily it becomes a hotspot
    p.curve = rand() < .35 ? NIGHT : DAY;
    p.size = .48 + .32*rand();
    p.rolls = Array.from({length:24}, rand);         // different places each hour
    p.broad = Math.abs(Math.sin((p.id + 1) * 91.17) * 31415.9265) % 1 < .16;
    if (p.broad){ p.size = 1.7 + .9*rand(); p.fall = .8; p.chance = .3 + .25*nearness(p.lat, p.lng); }   // a broad area, not a point
    describe(p, false, p.broad);
    SPOTS.push(p);
  }

// Ring streets: a streak of heat along a street (some long), or a patch across an area, with one bubble in the middle
for (let lat = B.south; lat < B.north; lat += .012)
  for (let lng = B.west; lng < B.east; lng += .016){
    if (rand() > .55) continue;
    const roll = rand(), area = roll < .15, wide = !area && roll < .4;
    const a = [0, 90, 35, 125, 60, 150][Math.floor(rand()*6)] * Math.PI/180;
    const half = wide ? 5 + Math.floor(rand()*4) : 2 + Math.floor(rand()*2), step = wide ? .0013 : .0009;
    const lead = {id:SPOTS.length, lat:lat + rand()*.012, lng:lng + rand()*.016, ring:true, bubble:true, size:area ? .8 : wide ? .6 : .5};
    Object.assign(lead, {half, step, area});
    lead.chance = .45 + .2*nearness(lead.lat, lead.lng);
    lead.curve = rand() < .7 ? NIGHT : DAY;       // most break-ins happen after dark
    lead.rolls = Array.from({length:24}, rand);
    describe(lead, true);
    SPOTS.push(lead);
    const follower = (dLat, dLng, size, fall) => SPOTS.push({id:SPOTS.length, lat:lead.lat + dLat, lng:lead.lng + dLng/.62, ring:true, bubble:false,
      size, chance:lead.chance, curve:lead.curve, rolls:lead.rolls, sid:lead.id, fall});
    if (area){
      for (let i = 0; i < 16; i++){
        const angle = rand()*2*Math.PI, d = .0012 + rand()*.0038;
        follower(Math.sin(angle)*d, Math.cos(angle)*d, .5 + .25*rand(), 1 - .55*d/.005);
      }
    } else if (STREETS[lead.id]){
      // follow the real road: the lead sits mid-road and the heat runs along its actual shape
      const road = STREETS[lead.id];
      lead.lat = road[half][0]; lead.lng = road[half][1];
      for (let j = -half; j <= half; j++)
        if (j) SPOTS.push({id:SPOTS.length, lat:road[j + half][0], lng:road[j + half][1], ring:true, bubble:false,
          size:wide ? .5 : .42, chance:lead.chance, curve:lead.curve, rolls:lead.rolls, sid:lead.id, fall:1 - .45*Math.abs(j)/(half + 1)});
    } else {
      for (let j = -half; j <= half; j++)
        if (j) follower(Math.sin(a)*step*j, Math.cos(a)*step*j, wide ? .5 : .42, 1 - .45*Math.abs(j)/(half + 1));
    }
  }
}
if (DEMO) CITIES.forEach((c, i) => seedArea(c.box, i ? .8 : 1));
// snitches you posted: always on, kept in this browser
const mineSpot = m => ({id:m.id, lat:m.lat, lng:m.lng, bubble:true, mine:true, size:.6, chance:1, curve:NIGHT, rolls:Array(24).fill(0),
  sale:m.sale, free:m.free, gift:m.free, price:m.price, story:[m.title, 'Posted by you from ' + m.city + '. Demo only.']});
store.mine.forEach(m => SPOTS.push(mineSpot(m)));
const spotById = id => SPOTS.find(p => p.id === id);
const kindOf = p => p.ring ? 'Ring doorbell' : p.meet ? 'Meet cute' : p.free ? (p.sale ? 'Free footage' : 'Free favour') : p.sale ? 'Has footage' : 'Wanted';
// which bubbles the filter chips and settings let through
let filter = 'all';
const visible = p => {
  if (p.gone || (p.of && p.of.gone)) return false;
  const q = p.of || (p.sid != null ? SPOTS[p.sid] : p);   // heat along a street follows its bubble
  if (store.prefs.noring && q.ring) return false;
  return filter === 'all' || (filter === 'ring' ? !!q.ring : filter === 'free' ? !!q.free : filter === 'sale' ? q.sale && !q.free : !q.sale && !q.free);
};
// 0 = quiet, otherwise how strong the spot is at that hour
// dates: dayAgo is how many days back the map is looking (0 = today). Live is today at the last slider stop.
const CATS = {bike_theft:'Bike theft', hit_and_run:'Hit and run', car_damage:'Car damage', lost_property:'Lost property', other:'Other'};
const CRIME_CATS = ['bike_theft', 'hit_and_run', 'car_damage'];
const isoDay = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const AHEAD_DAYS = 90;   // how far ahead footage can be asked for (m11.sql allows the same)
// negative means days ahead
const daysAgoOf = iso => { const d = new Date(iso + 'T00:00'); return isNaN(d) ? 0 : Math.max(-AHEAD_DAYS, Math.round((startOfDay(new Date()) - d) / 864e5)); };
const dayDate = n => { const d = startOfDay(new Date()); d.setDate(d.getDate() - n); return d; };
const fmtDay = n => dayDate(n).toLocaleDateString([], {weekday:'short', day:'numeric', month:'short'});
const fmtStamp = d => d.toLocaleString([], {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
// real posts: live shows every open post; any other moment shows posts from within an hour and a half of it
function realHeat(p, h, d){
  if (d === 0 && h === 23) return p.exp > new Date() ? 1 : 0;
  const t = dayDate(d); t.setHours(h, 0, 0, 0);
  return Math.abs(p.at - t) <= 5400000 ? 1 : 0;
}
// past is blue and the future green, deeper the further away. Within three hours counts as now
function whenLook(at){
  const ms = at - Date.now(), a = Math.abs(ms), hr = 36e5, day = 864e5;
  if (a <= 3 * hr) return {tone:'', dir:'', level:0, label:'Live'};
  const dir = ms < 0 ? 'past' : 'next', level = a <= 2 * day ? 1 : a <= 14 * day ? 2 : 3;
  const n = a < 2 * day ? Math.round(a / hr) + 'h' : a < 14 * day ? Math.round(a / day) + 'd' : a < 70 * day ? Math.round(a / (7 * day)) + 'w' : a < 730 * day ? Math.round(a / (30.4 * day)) + 'mo' : Math.round(a / (365 * day)) + 'y';
  return {tone:dir + level, dir, level, label:ms < 0 ? n + ' ago' : 'in ' + n};
}
// the demo bubbles are made up, so in the live view some are placed before and after now to show the colours
const DEMO_SHIFTS = [0, 0, 0, 0, 0, 0, 0, 0, -7, -30, -5*24, -30*24, 9, 3*24, 20*24, -9*24];
function timeOf(p){
  if (p.real) return p.at;
  if (hour === 23 && !dayAgo){
    let shift = p.mine ? 0 : DEMO_SHIFTS[(p.sid ?? p.id) % DEMO_SHIFTS.length];
    if (shift > 0 && (p.sale || p.meet)) shift = -shift;   // nobody has footage of something that has not happened
    return new Date(Date.now() + shift * 36e5);
  }
  const t = dayDate(dayAgo); t.setHours(hour, 0, 0, 0); return t;
}
function heatAt(p, h, d = dayAgo){
  if (p.real) return realHeat(p, h, d);
  if (d < 0 && (p.sale || p.meet)) return 0;
  const odds = p.chance * p.curve[h];
  // one roll covers up to three hours, so spots linger rather than all changing at once; each past day rolls differently
  const roll = p.rolls[((Math.floor((h + (p.sid ?? p.id)%3) / 3) + d*5) % 24 + 24) % 24];
  return roll < odds ? (.45 + .55*(1 - roll/odds)) * (p.fall || 1) : 0;   // street spots share their lead's roll
}


// film grain: random light and dark specks, drawn once and tiled at half size so it stays fine on sharp screens
{
  const c = Object.assign(document.createElement('canvas'), {width:256, height:256}), g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4){
    const light = Math.random() < .5;
    img.data[i] = img.data[i+1] = img.data[i+2] = light ? 255 : 0;
    img.data[i+3] = 40 + Math.random()*215;
  }
  g.putImageData(img, 0, 0);
  $('#grain').style.backgroundImage = 'url(' + c.toDataURL() + ')';
  const c2 = document.createElement('canvas'); c2.width = c.width; c2.height = c.height;   // same grain, pre-faded, for the landing page
  const g2 = c2.getContext('2d'); g2.globalAlpha = .1; g2.drawImage(c, 0, 0);
  document.documentElement.style.setProperty('--grain', 'url(' + c2.toDataURL() + ')');
}

// the landing page's two heat blobs: noise bends each circle out of shape, and each slowly swells and shrinks.
// Drawn at a quarter of the screen's size (the glow is soft, so it scales up cleanly)
const landingGlow = (() => {
  const page = $('#landing'), c = page.querySelector('.glow'), g = c.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)'), wide = matchMedia('(min-width: 900px)');
  // colour from the centre (0) to the edge (1)
  const ramp = Object.assign(document.createElement('canvas'), {width:256, height:1}).getContext('2d');
  const grad = ramp.createLinearGradient(0, 0, 256, 0);
  [[0,'#ffd24a'], [.22,'#ff9a2a'], [.4,'#d8453f'], [.65,'#7a2bb0'], [.85,'rgba(60,10,110,.35)'], [1,'rgba(60,10,110,0)']].forEach(s => grad.addColorStop(...s));
  ramp.fillStyle = grad; ramp.fillRect(0, 0, 256, 1);
  const lut = ramp.getImageData(0, 0, 256, 1).data;
  const hash = (x, y) => {
    let n = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
    n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
    return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
  };
  const noise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy, fx = u*u*(3 - 2*u), fy = v*v*(3 - 2*v);
    const a = hash(ix, iy), b = hash(ix+1, iy), d = hash(ix, iy+1), e = hash(ix+1, iy+1);
    return a + (b-a)*fx + (d-a)*fy + (a-b-d+e)*fx*fy;
  };
  const fbm = (x, y) => (noise(x, y)*4 + noise(x*2, y*2)*2 + noise(x*4, y*4)) / 7;
  let frame = 0, last = 0;
  function draw(ms){
    const W = page.clientWidth, H = page.clientHeight, w = Math.ceil(W/4), h = Math.ceil(H/4);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h){ c.width = w; c.height = h; }
    const img = g.createImageData(w, h), t = ms/1000;
    // [centre x, centre y, radius, seconds per pulse, noise seed], in screen pixels
    const blobs = wide.matches ? [[W+60, 230, 290, 9, 3], [-50, 600, 260, 11, 41]] : [[W*1.18, 190, 230, 9, 3], [W*-.12, 560, 200, 11, 41]];
    for (const [cx, cy, radius, period, seed] of blobs){
      const R = radius * (1 + .18*Math.sin(t*2*Math.PI/period + seed)), reach = R*1.8, k = 1.4/radius, drift = t*.07;
      for (let y = Math.max(0, Math.floor((cy-reach)/4)); y < Math.min(h, (cy+reach)/4); y++){
        for (let x = Math.max(0, Math.floor((cx-reach)/4)); x < Math.min(w, (cx+reach)/4); x++){
          const dx = x*4 - cx, dy = y*4 - cy;
          const wx = fbm(dx*k + seed + drift, dy*k) - .5, wy = fbm(dx*k + 19, dy*k + seed - drift) - .5;
          const d = Math.hypot(dx + wx*R*1.25, dy + wy*R*1.25) / R;
          if (d >= 1) continue;
          const i = (d*255 | 0) * 4, p = (y*w + x) * 4;
          if (lut[i+3] <= img.data[p+3]) continue;
          img.data[p] = lut[i]; img.data[p+1] = lut[i+1]; img.data[p+2] = lut[i+2]; img.data[p+3] = lut[i+3];
        }
      }
    }
    g.putImageData(img, 0, 0);
  }
  // about 30 frames a second, and only while the landing page is showing; one still frame with reduced motion
  function loop(ms){
    frame = 0;
    if (!page.classList.contains('on')) return;
    if (ms - last > 32){ last = ms; draw(ms); }
    if (!still.matches) frame = requestAnimationFrame(loop);
  }
  const start = () => { if (!page.classList.contains('on')) return; draw(performance.now()); if (!frame) frame = requestAnimationFrame(loop); };
  addEventListener('resize', start);
  still.addEventListener('change', start);
  return start;
})();

let hour = 23, dayAgo = 0, refresh = () => {}, goTo = null, setTransport = null, transportOn = false;
let pendingFly = null, flyTo = (lat, lng, z) => { pendingFly = [lat, lng, z]; }, mapCentre = () => ({lat:CITIES[0].lat, lng:CITIES[0].lng}), redraw = () => {}, applyLook = () => {};
let area = CITIES[0], replyTo = null, theMap = null;
const setArea = c => { area = c; $$('.areaName').forEach(e => e.textContent = c.name); };

function toast(text){
  const t = $('#toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('on'), Math.min(7000, Math.max(2200, 55 * text.length)));
}
// the map options popup: what to show, plus public transport
const syncLayers = () => $('#layersBtn').setAttribute('aria-pressed', filter !== 'all' || transportOn);
$('#layersBtn').addEventListener('click', () => { const was = !$('#mapOpts').hidden; closeSheet(); closeTimer(); closeCities(); $('#mapOpts').hidden = was; if (!was) $('#mapOpts').focus({preventScroll:true}); });
$('#layersShut').addEventListener('click', () => $('#mapOpts').hidden = true);
addEventListener('keydown', e => { if (e.key === 'Escape') $('#mapOpts').hidden = true; });
const applyFont = () => { document.body.classList.toggle('tight', store.prefs.tight !== false); $('#fontRow').setAttribute('aria-checked', store.prefs.tight !== false); };
$('#fontRow').addEventListener('click', () => { store.prefs.tight = store.prefs.tight === false; persist(); applyFont(); });
applyFont();
// logo ideas, for comparing (all three are drawn on the same canvas, so they sit in the same place)
const LOGO_IMGS = $$('img[src="logo.webp"]');
const applyLogo = () => {
  const pick = ['logo2.webp', 'logo3.webp'].includes(store.prefs.logo) ? store.prefs.logo : 'logo.webp';
  LOGO_IMGS.forEach(i => i.setAttribute('src', pick));
  $$('#logoPick button').forEach(b => b.setAttribute('aria-pressed', b.dataset.logo === pick));
};
$$('#logoPick button').forEach(b => b.addEventListener('click', () => { store.prefs.logo = b.dataset.logo; persist(); applyLogo(); }));
applyLogo();
$('#demoRow').hidden = !DEMO_ALLOWED;
$('#demoRow').setAttribute('aria-checked', DEMO);
$('#demoRow').addEventListener('click', () => { store.prefs.demo = !DEMO; persist(); location.reload(); });
if (DEMO_ALLOWED && !DEMO && BACKEND.mode === 'local') setTimeout(() => toast('No real posts yet. Turn on Demo data in Map options to preview.'), 900);
$('#lightRow').addEventListener('click', () => { store.prefs.light = !store.prefs.light; persist(); applyLook(); });
$('#transitRow').addEventListener('click', () => {
  if (!setTransport) return toast('The map is not ready yet');
  transportOn = !transportOn;
  setTransport(transportOn);
  $('#transitRow').setAttribute('aria-checked', transportOn); syncLayers();
  toast(transportOn ? 'Public transport on: tube lines and main bus routes' : 'Public transport off');
});
// The first time the map opens, ask for the person's location and show their area. Says nothing if they decline.
var askedWhere = false, foundMe = null, touchedMap = false;
function findMeOnce(){
  if (askedWhere || !navigator.geolocation) return;
  askedWhere = true;
  $('#explore').addEventListener('pointerdown', () => touchedMap = true, {once:true});
  navigator.geolocation.getCurrentPosition(({coords}) => {
    foundMe = [coords.latitude, coords.longitude];
    if (goTo) showFoundMe();
  }, () => {}, {timeout:20000, maximumAge:60000});
}
// leave the view alone if they have already started using the map, or came from a link to one post
function showFoundMe(){
  if (!foundMe) return;
  // during the alert setup, only dragging the map counts as having chosen a place
  const intro = typeof ALERTS !== 'undefined' && ALERTS.picking && ALERTS.picking.intro;
  goTo(...foundMe, intro ? !!ALERTS.picking.dragged : touchedMap || new URLSearchParams(location.search).has('spot'));
  foundMe = null;
}
$('#locate').addEventListener('click', () => {
  if (!goTo || !navigator.geolocation) return toast('Location is not available in this browser');
  toast('Finding you…');
  navigator.geolocation.getCurrentPosition(
    ({coords}) => goTo(coords.latitude, coords.longitude),
    err => toast(err.code === 1 ? 'Location is blocked: allow it in your browser settings'
      : err.code === 3 ? 'Finding you took too long, try again'
      : 'Your device could not find its location'),
    {timeout:20000, maximumAge:60000});
});

// Thermal colour ramp: [intensity 0-1, red, green, blue, alpha]
const RAMP = [[0,40,20,110,0],[.1,55,32,140,90],[.24,95,38,165,160],[.4,170,38,150,200],[.55,232,62,52,218],
  [.7,249,146,24,228],[.84,255,222,60,236],[1,255,251,230,245]];
const mix = (a,b,k) => a + (b-a)*k;
const LUT = Array.from({length:256}, (_,i) => {
  const t = i/255, j = Math.max(1, RAMP.findIndex(s => s[0] >= t)), a = RAMP[j-1], b = RAMP[j];
  return [1,2,3,4].map(k => Math.round(mix(a[k], b[k], (t-a[0])/(b[0]-a[0]))));
});

// Each hotspot is a cluster of uneven lobes [east, south, radius, weight], in units of the spot's size
function lobes(id){
  let n = id*7919 + 17;
  const r = () => (n = n*48271 % 2147483647) / 2147483647;
  const lean = r()*Math.PI, out = [[0,0,.7,.82]];
  for (let i = 0; i < 7; i++){
    const along = (r()-.5)*1.7, across = (r()-.5)*.7;
    out.push([along*Math.cos(lean) - across*Math.sin(lean), along*Math.sin(lean) + across*Math.cos(lean), .24 + .38*r(), .3 + .42*r()]);
  }
  return out;
}

// Draws every spot's strength as soft light, then colours the total
// one soft round blob, drawn once and stamped for every hotspot (quicker than a new gradient each time)
const BLOB = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), fill = g.createRadialGradient(64,64,0,64,64,64);
  fill.addColorStop(0, 'rgba(0,0,0,1)'); fill.addColorStop(.5, 'rgba(0,0,0,.5)'); fill.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fill; g.fillRect(0,0,128,128);
  return c;
})();
function drawHeat(canvas, blobs){
  const g = canvas.getContext('2d', {willReadFrequently:true}), W = canvas.width, H = canvas.height;
  g.clearRect(0,0,W,H);
  blobs.forEach(({x,y,r,v,shape}) => {
    if (v < .01) return;
    shape.forEach(([dx,dy,size,weight]) => {
      const cx = x + dx*r, cy = y + dy*r, rr = size*r*1.45;
      g.globalAlpha = Math.min(1, weight*v);
      g.drawImage(BLOB, cx-rr, cy-rr, 2*rr, 2*rr);
    });
  });
  g.globalAlpha = 1;
  const img = g.getImageData(0,0,W,H), d = img.data;
  for (let i = 0; i < d.length; i += 4){
    const c = LUT[d[i+3]];
    d[i] = c[0]; d[i+1] = c[1]; d[i+2] = c[2]; d[i+3] = c[3];
  }
  g.putImageData(img,0,0);
}

const HEART = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 10"><path d="M6 9.3C1 6 .4 3.5 2 2.1 3.3 1 5 1.5 6 3 7 1.5 8.7 1 10 2.1c1.6 1.400 1 3.900-4 7.200Z"/></svg>', 'image/svg+xml').documentElement;
const DOORBELL = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 10"><path fill-rule="evenodd" d="M4.5 0h3A1.5 1.5 0 0 1 9 1.5v7A1.5 1.5 0 0 1 7.5 10h-3A1.5 1.5 0 0 1 3 8.5v-7A1.5 1.5 0 0 1 4.5 0ZM6 3.2a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z"/></svg>', 'image/svg+xml').documentElement;
const CAMERA = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 10"><rect y="1" width="8" height="8" rx="1.5"/><path d="M9 4l3-2v6L9 6Z"/></svg>', 'image/svg+xml').documentElement;

let openSpot = null, opener = null;
function openSheet(p){
  openSpot = p;
  $('#sheetKind').textContent = (p.ring ? 'Ring doorbell · ' : '') + (p.meet ? 'Meet cute · Free' : p.free ? (p.sale ? 'Free footage' : 'Free favour') : p.sale ? 'Has footage' : 'Snitch wanted');
  $('#sheetTitle').textContent = p.story[0];
  $('#sheetText').textContent = p.story[1];
  const at = timeOf(p), w = whenLook(at), tag = $('#sheetLive');
  tag.hidden = !w.tone && (hour !== 23 || !!dayAgo);
  tag.textContent = w.label;
  if (w.tone) tag.dataset.when = w.tone; else delete tag.dataset.when;
  const time = String(hour).padStart(2,'0') + ':' + String((p.id * 17) % 60).padStart(2,'0'), when = dayAgo ? fmtDay(dayAgo) : 'today';
  $('#sheetMeta').textContent = p.meet ? 'Posted ' + when + ' at ' + time + ' · Free to reply' : p.free ? (p.sale ? 'Filmed ' : 'Asked ') + when + ' at ' + time + ' · Free' : (p.sale ? 'Filmed ' : 'Asked ') + when + ' at ' + time + ' · ' + (p.sale ? 'Tip ' : 'Reward ') + '£' + p.price + ' (coming soon)';
  if (!p.real && !p.meet && w.tone && hour === 23 && !dayAgo) $('#sheetMeta').textContent = (w.dir === 'next' ? 'For ' : p.sale ? 'Filmed ' : 'Asked ') + fmtStamp(at) + ' · ' + (p.free ? 'Free' : (p.sale ? 'Tip ' : 'Reward ') + '£' + p.price + ' (coming soon)');
  if (p.real) $('#sheetMeta').textContent = (p.sale ? 'Filmed ' : 'For ') + fmtStamp(p.at) + ' · ' + (p.free ? 'Free' : (p.sale ? 'Tip ' : 'Reward ') + '£' + p.price + ' (coming soon)') + ' · Expires ' + p.exp.toLocaleDateString([], {day:'numeric', month:'short'}) + (p.path ? ' · Covers ' + Math.min(500, Math.round(pathLength(p.path))) + ' m of street' : ' · Location approximate');
  if (p.broad) $('#sheetMeta').textContent += ' · Location approximate';
  $('#sheetGo').textContent = p.meet ? 'Reply with a selfie' : p.free ? (p.sale ? 'Get this snitch for free' : 'Send a snitch, no reward') : p.sale ? 'Tip £' + p.price + (p.ring ? ' for this footage' : ' for this snitch') : (p.ring ? 'Send Ring footage for a £' : 'Send a snitch for a £') + p.price + ' tip';
  const done = store.done.includes(p.id);
  $('#sheetGo').disabled = done;
  if (done) $('#sheetGo').textContent = 'Done: see Activity';
  $('#sheetBlock').hidden = $('#sheetReport').hidden = !(p.real && !p.own);
  if (p.real && typeof inboxSheet === 'function') inboxSheet(p);
  $('#sheetSave').textContent = store.saved.includes(p.id) ? 'Saved' : 'Save';
  $('#sheetSave').setAttribute('aria-pressed', store.saved.includes(p.id));
  closeTimer(); closeCities();
  opener = document.activeElement;
  $('#sheet').hidden = false;
  $('#sheet').focus({preventScroll:true});
}
function closeSheet(){
  $('#mapOpts').hidden = true;
  const hadFocus = $('#sheet').contains(document.activeElement);
  openSpot = null; $('#sheet').hidden = true;
  if (hadFocus && opener && opener.isConnected) opener.focus({preventScroll:true});
}
$('#shut').addEventListener('click', closeSheet);
{
  const sheet = $('#sheet');
  let from = null, dragging = false, last = null, speed = 0;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  sheet.addEventListener('pointerdown', e => { from = e.clientY; dragging = false; last = e; speed = 0; sheet.style.transition = 'none'; });
  sheet.addEventListener('pointermove', e => {
    if (from === null) return;
    const dy = e.clientY - from;
    if (!dragging){ if (Math.abs(dy) < 10) return; dragging = true; sheet.setPointerCapture(e.pointerId); }
    speed = (e.clientY - last.clientY) / Math.max(1, e.timeStamp - last.timeStamp); last = e;
    sheet.style.transform = 'translateY(' + (dy > 0 ? dy : dy / 6) + 'px)';   // resists being pulled up
  });
  const release = e => {
    if (from === null) return;
    const dy = e.clientY - from; from = null;
    if (!dragging) return;
    if (e.timeStamp - last.timeStamp > 80) speed = 0;   // held still: not a flick
    const go = e.type === 'pointerup' && dy + speed * 200 > 110;
    sheet.style.transition = still() ? 'none' : 'transform .25s cubic-bezier(.2,.8,.2,1)';
    sheet.style.transform = go ? 'translateY(110%)' : '';
    if (go) setTimeout(() => { closeSheet(); sheet.style.transform = sheet.style.transition = ''; }, still() ? 0 : 220);
  };
  sheet.addEventListener('pointerup', release);
  sheet.addEventListener('pointercancel', release);
}
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
$('#sheetGo').addEventListener('click', () => {
  const spot = openSpot;
  if (!spot) return;
  if (spot.real) return inboxGo(spot);
  const title = spot.story[0];
  if (spot.meet){
    store.done.push(spot.id); logAct('Replied with a selfie: ' + title, 0);
    closeSheet(); return toast('Demo only: your reply was sent');
  }
  if (spot.sale){
    if (spot.price > store.balance){ return toast('Not enough balance: add funds in your wallet'); }
    store.balance -= spot.price; store.done.push(spot.id); store.buys.unshift({id:spot.id, price:spot.price, at:Date.now()});
    logAct((spot.price ? 'Tipped: ' : 'Got for free: ') + title, -spot.price);
    closeSheet(); return toast(spot.price ? 'Preview: no money moved. See Received in your account' : 'Added to Received, free');
  }
  closeSheet(); replyTo = spot; location.hash = 'submit';
});
$('#sheetSave').addEventListener('click', () => {
  const p = openSpot; if (!p) return;
  const i = store.saved.indexOf(p.id);
  if (i < 0) store.saved.push(p.id); else store.saved.splice(i, 1);
  persist();
  $('#sheetSave').textContent = i < 0 ? 'Saved' : 'Save';
  $('#sheetSave').setAttribute('aria-pressed', i < 0);
  toast(i < 0 ? 'Saved to your account' : 'Removed from saved');
});
$('#sheetShare').addEventListener('click', async () => {
  const p = openSpot; if (!p) return;
  const url = location.origin + location.pathname + '?spot=' + p.id + '#explore';
  try {
    if (navigator.share) await navigator.share({title:p.story[0], url});
    else { await navigator.clipboard.writeText(url); toast('Link copied'); }
  } catch (e) { if (e.name !== 'AbortError') toast('Could not copy the link'); }
});

// city picker
const cityLive = () => {
  const out = new Map(CITIES.map(c => [c, 0]));
  SPOTS.forEach(p => { if (p.bubble && !p.mine && visible(p) && heatAt(p, hour) > 0) { p.city ||= cityAt(p.lat, p.lng); out.set(p.city, out.get(p.city) + 1); } });
  return out;
};
function renderCities(){
  const q = $('#cityQ').value.trim().toLowerCase(), live = cityLive(), ul = $('#cityList');
  ul.replaceChildren();
  CITIES.filter(c => c.name.toLowerCase().includes(q)).forEach(c => {
    const b = mk('button', 'row'); b.type = 'button';
    const text = mk('span', '', c.name); text.append(mk('small', '', live.get(c) + ' live now'));
    b.append(text, ...[(() => { const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('class', 'i'); sv.setAttribute('aria-hidden', 'true'); sv.innerHTML = '<use href="#right"/>'; return sv; })()]);
    b.addEventListener('click', () => { closeCities(); flyTo(c.lat, c.lng, 14); });
    const li = mk('li'); li.append(b); ul.append(li);
  });
  if (!ul.children.length) ul.append(mk('li', 's', 'No city matches that'));
}
function openCities(){
  closeSheet(); closeTimer();
  $('#cityQ').value = ''; renderCities();
  $('#cities').hidden = false;
  $('#cities').focus({preventScroll:true});
}
function closeCities(){ $('#cities').hidden = true; }
$('#cityBtn').addEventListener('click', () => $('#cities').hidden ? openCities() : closeCities());
$('#citiesShut').addEventListener('click', closeCities);
$('#cityQ').addEventListener('input', renderCities);
addEventListener('keydown', e => { if (e.key === 'Escape') closeCities(); });
$$('[data-cities]').forEach(b => b.addEventListener('click', () => { location.hash = 'explore'; setTimeout(openCities, 0); }));

// filter chips
$$('#filters button').forEach(b => b.addEventListener('click', () => {
  filter = b.dataset.f;
  $$('#filters button').forEach(c => c.setAttribute('aria-pressed', c === b));
  syncLayers(); refresh();
}));

// jump to a bubble on the map from any list
function openSpotOnMap(p, hr, day){
  location.hash = 'explore';
  if (hr != null) render(hr, day ?? dayAgo);
  flyTo(p.lat, p.lng, 16);
  setTimeout(() => openSheet(p), 300);
}

// the lists behind Account, Wallet and Find
function spotRow(p, note, hr, day){
  const b = mk('button', 'row'); b.type = 'button';
  const t = mk('span', '', p.story[0]);
  t.append(mk('small', '', kindOf(p) + ' · ' + (p.free ? 'Free' : '£' + p.price) + (note ? ' · ' + note : '')));
  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('class', 'i'); sv.setAttribute('aria-hidden', 'true'); sv.innerHTML = '<use href="#right"/>';
  b.append(t, sv);
  b.addEventListener('click', () => openSpotOnMap(p, hr, day));
  return b;
}
function renderSub(kind){
  const body = $('#subBody'); body.replaceChildren();
  if (typeof inboxRender === 'function' && inboxRender(kind, body)) return;
  if (typeof modRender === 'function' && modRender(kind, body)) return;
  if (typeof LIVE !== 'undefined' && LIVE.render(kind, body)) return;
  if (typeof dataRender === 'function' && dataRender(kind, body)) return;
  if (typeof alertsRender === 'function' && alertsRender(kind, body)) return;
  if (typeof pilotRender === 'function' && pilotRender(kind, body)) return;
  if (typeof setupRender === 'function' && setupRender(kind, body)) return;
  const titles = {saved:'Saved', mine:'My snitches', buys:'Received', settings:'Settings', results:'Results', activity:'Activity'};
  if (POLICY[kind]) titles[kind] = POLICY[kind].title;
  titles.signin = BACKEND.user() ? 'Your account' : 'Sign up or sign in';
  $('#subTitle').textContent = titles[kind];
  let accepted = agreed; try { accepted = accepted || sessionStorage.getItem('snitchTerms') === TERMS_VERSION; } catch (e) {}
  $('#subClose').dataset.go = !accepted && POLICY[kind] ? 'welcome' : kind === 'activity' ? 'wallet' : kind === 'results' ? 'find' : 'account';
  const note = t => body.append(mk('p', 's', t));
  const toggle = (label, sub, get, set) => {
    const b = mk('button', 'row'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', get());
    const t = mk('span', '', label); t.append(mk('small', '', sub));
    b.append(t, mk('span', 'pill')); b.lastChild.setAttribute('aria-hidden', 'true');
    b.addEventListener('click', () => { set(!get()); b.setAttribute('aria-checked', get()); persist(); });
    body.append(b);
  };
  if (kind === 'signin'){
    const u = BACKEND.user();
    if (BACKEND.mode === 'local') note('Accounts are not connected yet. In this demo everything stays in your browser.');
    else if (u){
      note('Signed in as ' + u.email + '.');
      const o = mk('button', 'cta', 'Sign out'); o.type = 'button';
      o.addEventListener('click', () => BACKEND.signOut().then(() => { toast('Signed out'); renderSub('signin'); }).catch(e => toast(e.message)));
      body.append(o);
    } else {
      note('Enter your email and we will send you a one-time sign-in link. No password needed. The same link creates your account if you are new. You must be 18 or over.');
      const f = mk('label', 'field wide', 'Email'); const i = mk('input'); i.type = 'email'; i.autocomplete = 'email'; i.placeholder = 'you@example.com'; f.append(i);
      const b = mk('button', 'cta', 'Email me a link'); b.type = 'button';
      b.addEventListener('click', () => {
        if (!i.checkValidity() || !i.value) return toast('Enter a valid email address');
        BACKEND.signIn(i.value.trim()).then(() => { toast('Check your email for the sign-in link'); codeEntry(body, i.value.trim()); }).catch(e => toast(e.message));
      });
      body.append(f, b);
    }
  } else if (POLICY[kind]){
    const pg = POLICY[kind]; note(pg.intro);
    body.append(mk('p', 's fine', 'Draft: not yet reviewed by a solicitor.'));
    pg.parts.forEach(([h, t]) => { body.append(mk('h2', 'part', h)); note(t); });
  } else if (kind === 'saved'){
    const l = store.saved.map(spotById).filter(Boolean);
    if (l.length) l.forEach(p => body.append(spotRow(p))); else note('Nothing saved yet. Open a bubble on the map and tap Save.');
  } else if (kind === 'mine'){
    const l = store.mine.map(m => spotById(m.id)).filter(Boolean);
    const real = SPOTS.filter(p => p.real && p.own && !p.gone);
    real.forEach(p => body.append(ownRow(p)));
    if (l.length) l.forEach(p => body.append(spotRow(p))); else if (!real.length) note('You have not shared anything yet. Tap the plus button on the map.');
  } else if (kind === 'buys'){
    note('Preview: tips are coming soon and no money moves.');
    const l = store.buys.map(b => [spotById(b.id), b]).filter(x => x[0]);
    if (l.length) l.forEach(([p, b]) => body.append(spotRow(p, b.price ? 'tipped ' + money(b.price) : 'free'))); else note('Nothing received yet. Open a footage bubble on the map.');
  } else if (kind === 'activity'){
    note('Preview: sample activity. No real money is held, sent or received.');
    if (!store.acts.length) note('No activity yet.');
    store.acts.forEach(a => {
      const r = mk('div', 'row'); const t = mk('span', '', a.text);
      t.append(mk('small', '', new Date(a.at).toLocaleString([], {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'})));
      r.append(t, mk('span', 'amt', a.amt ? (a.amt > 0 ? '+' : '') + money(a.amt) : 'Free'));
      body.append(r);
    });
  } else if (kind === 'results'){
    const h = renderSub.hour ?? 23, d = renderSub.day ?? 0, B = area.box, found = SPOTS.filter(p => p.bubble && p.lat > B.south && p.lat < B.north && p.lng > B.west && p.lng < B.east && visible(p))
      .map(p => [p, heatAt(p, h, d)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 15);
    note(found.length ? 'The busiest ' + found.length + ' in ' + area.name + (h === 23 && !d ? ' right now.' : ' on ' + fmtDay(d) + ' at ' + String(h).padStart(2, '0') + ':00.') : 'Nothing was happening in ' + area.name + ' then. Try another time.');
    found.forEach(([p]) => body.append(spotRow(p, null, h, d)));
  } else if (kind === 'settings'){
    toggle('Softer heat', 'Draw the heat map fainter', () => store.prefs.soft, v => { store.prefs.soft = v; applyLook(); });
    toggle('Hide Ring doorbell', 'Take street streaks off the map', () => store.prefs.noring, v => { store.prefs.noring = v; refresh(); });
    const r = mk('button', 'row'); r.type = 'button'; const t = mk('span', '', 'Reset demo data'); t.append(mk('small', '', 'Clears your balance, saved bubbles and snitches'));
    r.append(t);
    r.addEventListener('click', () => { try { localStorage.removeItem('snitchState'); } catch (e) {} location.hash = 'account'; location.reload(); });
    body.append(r);
  }
}
function renderAccount(){
  $('#acSaved').textContent = store.saved.length ? store.saved.length + ' bookmarked' : 'Bubbles you have bookmarked';
  $('#acWho').textContent = BACKEND.user() ? BACKEND.user().email : 'Not signed in';
  $('#acSignin').firstChild.textContent = BACKEND.user() ? 'Your account' : 'Sign in';
  $('#acSignin').lastElementChild.textContent = BACKEND.mode !== 'supabase' ? 'Accounts need the backend' : BACKEND.user() ? 'Signed in. Sign out here' : 'We email you a sign-in link';
  $('#acMine').textContent = store.mine.length ? store.mine.length + ' shared' : 'Videos you have shared';
  $('#acBuys').textContent = store.buys.length ? store.buys.length + ' received' : 'Footage you have received';
}
function renderWallet(){
  $('#walletBal').textContent = money(store.balance);
  $('#wdSub').textContent = store.balance > 0 ? 'Send ' + money(store.balance) + ' to your bank' : 'Nothing to withdraw yet';
}
$$('[data-add]').forEach(b => b.addEventListener('click', () => {
  const v = +b.dataset.add; store.balance += v; logAct('Added funds', v); renderWallet(); toast(money(v) + ' added (demo money)');
}));
$('#withdraw').addEventListener('click', () => {
  if (store.balance <= 0) return toast('Nothing to withdraw yet');
  const v = store.balance; store.balance = 0; logAct('Withdrew to bank', -v); renderWallet(); toast(money(v) + ' on its way (demo only)');
});

// submit: post your own bubble, or answer someone else's
let postKind = 'sale';
$$('#postCard [data-kind]').forEach(b => b.addEventListener('click', () => {
  postKind = b.dataset.kind;
  $$('#postCard [data-kind]').forEach(c => c.setAttribute('aria-pressed', c === b));
  $('#priceField').hidden = postKind === 'free';
  syncWhen();
}));
// footage you already have is from the past; footage you want can be of something still to come
function syncWhen(){
  const ahead = postKind !== 'sale', date = $('input[aria-label="Date filmed"]'), card = date.closest('.option');
  date.max = isoDay(dayDate(ahead ? -AHEAD_DAYS : 0));
  if (date.value > date.max) date.value = date.max;
  const title = ahead ? 'Pick the date and time' : 'Submit a video';
  card.querySelector('.t').textContent = title;
  card.querySelector('.s').textContent = ahead ? 'When it happened, or when it will' : 'Filmed earlier. You send it later, privately';
  card.querySelector('.hit').setAttribute('aria-label', title);
}
function renderSubmit(){
  $('#postCard').hidden = !!replyTo;
  $('#whereCard').hidden = !!replyTo || BACKEND.mode !== 'supabase';
  $('#replyBanner').hidden = !replyTo;
  if (replyTo){
    $('#replyBanner').textContent = 'Answering: ' + replyTo.story[0];
    $('#replyBanner').append(mk('small', '', replyTo.price ? money(replyTo.price) + ' tip, coming soon: no money moves' : 'No reward, a free favour'));
  }
}
// ---------- posts along a street (traced in street.js) ----------
const STREET = {on:false, picking:false, points:[], path:null, line:null, hooked:false, ids:0};
const STREET_MIN = 50, STREET_MAX = 500;   // metres
const metresBetween = (a, b) => 111320 * Math.hypot(b[0] - a[0], (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180));
const pathLength = pts => pts.slice(1).reduce((n, p, i) => n + metresBetween(pts[i], p), 0);
// the place a given distance along the line
function pathPoint(pts, d){
  for (let i = 1; i < pts.length; i++){
    const a = pts[i - 1], b = pts[i], seg = metresBetween(a, b);
    if (d <= seg) return seg ? [a[0] + (b[0] - a[0]) * d / seg, a[1] + (b[1] - a[1]) * d / seg] : a;
    d -= seg;
  }
  return pts[pts.length - 1];
}
const pathMiddle = pts => pathPoint(pts, pathLength(pts) / 2);
// soft heat all the way along a street post, drawn like any other spot. The bubble sits half way
function streetHeat(p){
  if (!p.path) return [];
  const len = pathLength(p.path), n = Math.max(2, Math.round(len / 45));
  return Array.from({length:n + 1}, (_, k) => {
    const [lat, lng] = pathPoint(p.path, len * k / n);
    return {id:500000 + ++STREET.ids, lat, lng, of:p, bubble:false, real:true, at:p.at, exp:p.exp, size:.45, fall:.85, chance:1, curve:p.curve, rolls:p.rolls};
  });
}

// real posts from the database (only when signed in): one spot per post, ids kept above the demo ids
const realSpot = r => {
  const own = !!r.mine, path = r.path || null, mid = path ? pathMiddle(path) : [r.lat, r.lng];
  return {path, street:r.street || null, id:1000000 + parseInt(r.id.slice(0, 13).replace('-', ''), 16), uid:r.id, lat:mid[0], lng:mid[1], bubble:true, real:true, own, size:.6, chance:1, curve:NIGHT, rolls:Array(24).fill(0),
    sale:r.kind !== 'ask', free:r.kind === 'free', gift:r.kind === 'free', price:Math.round(r.price_pence / 100), at:new Date(r.happened_at), exp:new Date(r.expires_at),
    story:[r.title, CATS[r.category] + (path ? ' · Along ' + (r.street || 'a street') : '') + (own ? ' · Your post' : '')]};
};
const placeSpot = p => SPOTS.push(p, ...streetHeat(p));
const friendly = e => {
  const m = String((e && e.message) || e);
  if (/terms_needed/.test(m)){ recordTerms(); return 'Accept the rules and Terms of use, then try again'; }
  return /crime_ref_needed/.test(m) ? 'That crime reference number is not valid'
    : /rate_limited/.test(m) ? 'That is a lot in a short time. Try again later'
    : /invite_needed/.test(m) ? (location.hash = 'invite', 'SNITCH is in a closed pilot. Add your invite code')
    : /outside_pilot/.test(m) ? 'The pilot only covers ' + ((typeof PILOT !== 'undefined' && PILOT.info && PILOT.info.area && PILOT.info.area.name) || 'one area') + ' for now'
    : /duplicate_post/.test(m) ? 'You already have a post with that title'
    : /posts_title_check/.test(m) ? 'Titles need 3 to 60 characters'
    : /future_crime/.test(m) ? 'A crime report must be about something that has already happened'
    : /street_length/.test(m) ? 'Mark between 50 and 500 m of street'
    : /bad_street/.test(m) ? 'That street name or line will not work. Try again'
    : /column.*(path|street)|(path|street).*column/.test(m) ? 'Street posts are not set up in the database yet'
    : /post_time/.test(m) ? 'Choose a date from the last five years to the next 90 days'
    : /posts_lat_check|posts_lng_check/.test(m) ? 'Posts must be in the UK'
    : /row-level security|permission denied/.test(m) ? (typeof MOD !== 'undefined' && MOD.status.banned ? 'Your account is banned. See Account notices' : 'You cannot do that right now')
    : m;
};
// your own real posts, with edit, done and delete
function ownRow(p){
  const wrap = mk('div', 'stack'), acts = mk('div', 'seg');
  const act = (t, f) => { const b = mk('button', '', t); b.type = 'button'; b.addEventListener('click', f); acts.append(b); };
  const gone = () => { p.gone = true; refresh(); redraw(); renderSub('mine'); };
  act('Edit title', () => {
    const f = mk('label', 'field wide', 'Title'), i = mk('input'); i.value = p.story[0]; i.maxLength = 60; f.append(i);
    const s = mk('button', 'go', 'Save'); s.type = 'button';
    s.addEventListener('click', () => {
      const t = i.value.trim(); if (t.length < 3) return toast('Titles need at least 3 characters');
      if (!checkIdentifying(t)) return;
      BACKEND.updatePost(p.uid, {title:t}).then(() => { p.story[0] = t; refresh(); redraw(); renderSub('mine'); toast('Saved'); }).catch(e => toast(friendly(e)));
    });
    wrap.replaceChildren(f, s); i.focus();
  });
  act('Mark done', () => BACKEND.updatePost(p.uid, {status:'fulfilled'}).then(() => { toast('Marked as done'); gone(); }).catch(e => toast(friendly(e))));
  act('Delete', () => { if (!confirm('Delete this post? This cannot be undone.')) return; BACKEND.deletePost(p.uid).then(() => { toast('Deleted'); gone(); }).catch(e => toast(friendly(e))); });
  wrap.append(spotRow(p, 'your post'), acts);
  return wrap;
}
$('#crimeSwearText').textContent = CRIME_SWEAR;
// the font stylesheet loads without holding up the page (kept out of the HTML so the security policy can bar inline scripts)
{ const f = $('#fonts'), on = () => { f.media = 'all'; }; if (f.sheet) on(); else f.addEventListener('load', on); }
// keeps the date of acceptance with the account; the database refuses posts and replies without it
function recordTerms(){
  if (BACKEND.mode === 'supabase' && BACKEND.user()) BACKEND.acceptTerms(TERMS_VERSION).catch(() => {});
}
BACKEND.ready.then(() => { if (agreed || (() => { try { return sessionStorage.getItem('snitchTerms') === TERMS_VERSION; } catch (e) { return false; } })()) recordTerms(); }).catch(() => {});
// real posts onto the map, once each
function addReal(rows){
  const have = new Set(SPOTS.filter(p => p.real && !p.gone).map(p => p.uid));
  rows.forEach(r => { if (!have.has(r.id)) placeSpot(realSpot(r)); });
  refresh(); redraw();
}
// after blocking or removing something: ask again, and take off the map whatever is no longer sent
async function reloadPosts(){
  const rows = await BACKEND.listPosts(), keep = new Set(rows.map(r => r.id));
  SPOTS.forEach(p => { if (p.real && !p.of && !keep.has(p.uid)) p.gone = true; });
  refresh(); redraw();
}
BACKEND.ready.then(async () => {
  if (BACKEND.mode !== 'supabase') return;
  const was = BACKEND.user() ? BACKEND.user().id : null;
  BACKEND.onAuth(u => { if ((u ? u.id : null) !== was) location.reload(); });   // signing in or out reloads, so the map matches
  if (!was){ if (!DEMO) toast('Sign in to see and post real snitches'); return; }
  const rows = await BACKEND.listPosts();
  addReal(rows);
  if (!rows.length && !DEMO) toast('No real posts yet. Be the first to post one.');
}).catch(e => toast(friendly(e)));

// submit and find start on today
{
  const now = new Date(), today = isoDay(now), hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const sd = $('input[aria-label="Date filmed"]'), st = $('input[aria-label="Time filmed"]'), fd = $('input[aria-label="Date to find"]'), ft = $('input[aria-label="Time to find"]');
  [sd, fd].forEach(i => { i.value = today; i.min = isoDay(dayDate(365)); });
  sd.max = today; fd.max = isoDay(dayDate(-AHEAD_DAYS));
  st.value = hm; ft.value = hm;
  const crime = () => { const c = CRIME_CATS.includes($('#postCat').value); $('#crimeRefField').hidden = !c; $('#policeNote').hidden = !c; $('#crimeSwearRow').hidden = !c; };
  $('#crimeRef').addEventListener('input', () => { $('#crimeSwear').checked = false; });
  $('#postCat').addEventListener('change', crime); crime();
}
$('#shareBtn').addEventListener('click', () => {
  if (replyTo){
    const p = replyTo; replyTo = null;
    store.balance += p.price; store.done.push(p.id);
    logAct('Sent a snitch: ' + p.story[0], p.price);
    toast(p.price ? money(p.price) + ' tip added to your wallet (demo money)' : 'Sent. Thank you');
    location.hash = 'explore'; return;
  }
  const title = $('#postTitle').value.trim();
  if (!title){ toast('Add a short title first'); $('#postTitle').focus(); return; }
  const free = postKind === 'free', price = free ? 0 : Math.min(500, Math.max(1, Math.round(+$('#postPrice').value) || 10));
  if (BACKEND.mode === 'supabase'){
    if (!BACKEND.user()){ toast('Sign in to post a real snitch'); location.hash = 'signin'; return; }
    const cat = $('#postCat').value, ref = $('#crimeRef').value.trim(), crime = CRIME_CATS.includes(cat);
    if (crime && !/^[A-Za-z0-9/-]{6,20}$/.test(ref)){ toast('Add the police crime reference number first'); $('#crimeRef').focus(); return; }
    if (crime && !$('#crimeSwear').checked){ toast('Tick the box to confirm the reference number is genuine'); $('#crimeSwear').focus(); return; }
    const filming = $('#submit .option.sel .hit').getAttribute('aria-label') === 'Start filming';
    const when = filming ? new Date() : new Date($('input[aria-label="Date filmed"]').value + 'T' + ($('input[aria-label="Time filmed"]').value || '00:00'));
    if (isNaN(when)){ toast('Choose a date and time'); return; }
    const ahead = when - Date.now();
    if (ahead > 0 && postKind === 'sale'){ toast('Footage you have must be of something that has already happened'); return; }
    if (ahead > AHEAD_DAYS * 864e5){ toast('Choose a date within the next 90 days'); return; }
    if (ahead > 0 && crime){ toast('A crime report must be about something that has already happened'); return; }
    if (!checkIdentifying(title)) return;
    if (STREET.on && !STREET.path){ toast('Trace the street on the map first'); $('#traceBtn').focus(); return; }
    const name = $('#streetName').value.trim();
    if (STREET.on && name && !checkIdentifying(name)) return;
    const along = STREET.on ? {path:STREET.path, street:name || null} : {};
    const mid = STREET.on && pathMiddle(STREET.path), c0 = mid ? {lat:mid[0], lng:mid[1]} : mapCentre(), btn = $('#shareBtn'); btn.disabled = true;
    BACKEND.createPost({kind:postKind, category:cat, title, price_pence:price * 100, lat:c0.lat, lng:c0.lng, happened_at:when.toISOString(), crime_ref:crime ? ref : null, ...along})
      .then(r => {
        const p = realSpot(r); placeSpot(p); resetStreet(); $('#postTitle').value = ''; $('#postCat').value = 'other'; $('#postCat').dispatchEvent(new Event('change')); $('#crimeRef').value = ''; $('#crimeSwear').checked = false;
        logAct('Posted: ' + title, 0); redraw(); toast(p.path ? 'Posted along the street' : 'Posted. Your location is rounded to about 100 m');
        openSpotOnMap(p, 23, 0);   // the live view shows every open post, past or coming up
      }).catch(e => toast(friendly(e))).finally(() => { btn.disabled = false; });
    return;
  }
  const c = mapCentre(), jitter = (store.mine.length % 7) * .0004;
  const m = {id:100000 + store.mine.length, lat:c.lat + jitter, lng:c.lng - jitter, sale:postKind === 'sale', free, price, title, city:cityAt(c.lat, c.lng).name};
  store.mine.push(m); logAct('Posted: ' + title, 0); persist();
  const p = mineSpot(m); SPOTS.push(p);
  $('#postTitle').value = '';
  redraw();
  openSpotOnMap(p, hour);
});
$('#findBtn').addEventListener('click', () => {
  const live = $('#find .option.sel .hit').getAttribute('aria-label') === 'Live';
  renderSub.hour = live ? 23 : (+$('#find input[type=time]').value.slice(0, 2) || 23);
  renderSub.day = live ? 0 : daysAgoOf($('#find input[type=date]').value);
  location.hash = 'results';
});

function loadGoogleMap(key){
  const fail = () => {
    $('#gmap').hidden = true; $('#badge').hidden = true;
    $('#nomap').hidden = false; $('#nomap').textContent = 'The map could not be loaded. Check your connection, then refresh.';
  };
  if (!key) return fail();
  window.initMap = () => {
    $('#nomap').hidden = true;
    const STYLES = [
      {elementType:'geometry',stylers:[{color:'#08080a'}]},
      {elementType:'labels.text.fill',stylers:[{color:'#86868c'}]},
      {elementType:'labels.text.stroke',stylers:[{color:'#222226'}]},   // not the ground colour, or the cut-out would remove it
      {elementType:'labels.icon',stylers:[{visibility:'off'}]},
      {featureType:'poi',stylers:[{visibility:'off'}]},
      {featureType:'road',elementType:'geometry',stylers:[{color:'#303036'}]},
      {featureType:'transit',stylers:[{visibility:'off'}]},
      {featureType:'water',elementType:'geometry',stylers:[{color:'#000000'}]}
    ];
    // public transport mode shows stations and lines, and the heat steps back
    const TRANSPORT_STYLES = STYLES.filter(r => r.featureType !== 'transit').concat([
      {featureType:'transit.line',stylers:[{visibility:'off'}]},
      {featureType:'transit.station',stylers:[{visibility:'on'}]},
      {featureType:'transit.station',elementType:'labels.text.fill',stylers:[{color:'#d9d9d9'}]},
      {featureType:'transit.station',elementType:'labels.icon',stylers:[{visibility:'on'}]}
    ]);
    // light version of the same map: pale roads and water, no points of interest
    const LIGHT_STYLES = [
      {elementType:'geometry',stylers:[{color:'#e9e9ee'}]},
      {elementType:'labels.text.fill',stylers:[{color:'#6b6b73'}]},
      {elementType:'labels.text.stroke',stylers:[{color:'#f5f5f7'}]},
      {elementType:'labels.icon',stylers:[{visibility:'off'}]},
      {featureType:'poi',stylers:[{visibility:'off'}]},
      {featureType:'road',elementType:'geometry',stylers:[{color:'#ffffff'}]},
      {featureType:'transit',stylers:[{visibility:'off'}]},
      {featureType:'water',elementType:'geometry',stylers:[{color:'#c7d3df'}]}
    ];
    const LIGHT_TRANSPORT = LIGHT_STYLES.filter(r => r.featureType !== 'transit').concat([
      {featureType:'transit.line',stylers:[{visibility:'off'}]},
      {featureType:'transit.station',stylers:[{visibility:'on'}]},
      {featureType:'transit.station',elementType:'labels.text.fill',stylers:[{color:'#2a2a33'}]},
      {featureType:'transit.station',elementType:'labels.icon',stylers:[{visibility:'on'}]}
    ]);
    const stylesNow = () => store.prefs.light ? (transportOn ? LIGHT_TRANSPORT : LIGHT_STYLES) : (transportOn ? TRANSPORT_STYLES : STYLES);
    const map = new google.maps.Map($('#gmap'), {
      center:{lat:51.5130,lng:-0.1332}, zoom:15, minZoom:5, maxZoom:17,
      restriction:{latLngBounds:UK, strictBounds:false},
      disableDefaultUI:true, keyboardShortcuts:false, clickableIcons:false, gestureHandling:'greedy', backgroundColor:'#08080a',
      styles:STYLES
    });
    // tube, Elizabeth line and DLR in their official colours, plus some main bus routes (TfL open data)
    const LINES = [['bakerloo','#b36305'],['central','#e32017'],['circle','#ffd300'],['district','#00a14b'],['hammersmith-city','#f3a9bb'],
      ['jubilee','#a0a5a9'],['metropolitan','#b5006b'],['northern','#f2f2f2'],['piccadilly','#2f6fe0'],['victoria','#0098d4'],
      ['waterloo-city','#95cdba'],['elizabeth','#8a6fd1'],['dlr','#00b7ba']];
    const BUSES = ['8','9','11','12','15','19','24','25','29','38','73','148'];
    let drawn = null;   // the polylines, fetched the first time the mode is switched on
    const loadLines = () => drawn ||= Promise.allSettled([
      ...LINES.map(([id, colour]) => [id, colour, 3.2, .95]),
      ...BUSES.map(id => [id, '#ff4a3d', 1.8, .75])
    ].map(async ([id, colour, weight, opacity]) => {
      const j = await (await fetch('https://api.tfl.gov.uk/Line/' + id + '/Route/Sequence/outbound')).json();
      return (j.lineStrings || []).flatMap(x => JSON.parse(x)).map(path => new google.maps.Polyline({
        path:path.map(([lng, lat]) => ({lat, lng})), strokeColor:colour, strokeWeight:weight, strokeOpacity:opacity, clickable:false, zIndex:weight > 2 ? 2 : 1
      }));
    })).then(all => all.flatMap(r => r.status === 'fulfilled' ? r.value : []));
    const shown = new Map(); // spot id -> its heat and bubble, only for spots near the view
    const canvas = Object.assign(document.createElement('canvas'), {className:'heatmap'});
    const SCALE = 3, MARGIN = 120; // heat is soft, so it is drawn small and stretched
    let origin = {x:0, y:0}, frame = 0;
    // move each spot's strength towards its target, so hotspots fade in and out in place
    const animate = () => {
      cancelAnimationFrame(frame);
      const instant = document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
      let last = performance.now();
      const step = now => {
        const k = instant ? 1 : Math.min(1, Math.max(0, now - last)/220);
        last = now;
        let moving = false;
        shown.forEach(i => {
          i.v += (i.target - i.v)*k;
          if (Math.abs(i.target - i.v) < .01) i.v = i.target; else moving = true;
        });
        drawHeat(canvas, map.getZoom() >= 11 ? [...shown.values()] : []);   // heat only when zoomed in; further out the numbered circles tell the story
        if (moving) frame = requestAnimationFrame(step);
      };
      step(last + (instant ? 220 : 16));
    };
    const badge = $('#badge');
    const overlay = new google.maps.OverlayView();

    const ensureAsk = item => {
      const p = item.p;
      const ask = Object.assign(document.createElement('button'), {type:'button', className:'ask'});
      ask.innerHTML = `<span class="on-air"><svg viewBox="0 0 22 18"><circle cx="11" cy="9" r="2.6" fill="currentColor" stroke="none"/><path d="M7 5a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M4 2a10 10 0 0 0 0 14M18 2a10 10 0 0 1 0 14"/></svg>Live</span>? <span>£${p.price}</span>`;
      const mark = p.ring ? DOORBELL : p.meet ? HEART : p.sale ? CAMERA : null;
      if (mark) ask.childNodes[1].replaceWith(mark.cloneNode(true), ' ');
      if (p.free){ ask.classList.add('free'); ask.lastElementChild.textContent = 'Free'; }
      else if (p.sale) ask.classList.add('sale');
      const what = p.meet ? 'Free meet-cute' : p.free ? (p.sale ? 'Free footage' : 'Free favour') : p.sale ? 'Has footage' : 'Wanted';
      ask.dataset.name = `${p.broad ? 'Approximate area, ' : ''}${p.ring ? 'Ring doorbell, ' : ''}${what}, ${p.free ? 'free' : '£' + p.price}: ${p.story[0]}`;
      ask.setAttribute('aria-label', ask.dataset.name);
      ask.addEventListener('click', () => openSheet(p));
      google.maps.OverlayView.preventMapHitsFrom(ask);
      overlay.getPanes().floatPane.append(ask);
      item.ask = ask;
      return ask;
    };
    const make = p => ({p, ask:null, shape:lobes(p.id), v:0, target:0, x:0, y:0, r:0, px:0, py:0});

    // numbered bubbles: bubbles close together on screen merge, at every zoom level (never at the closest zoom)
    const clusterEls = [];
    const fmtN = n => n >= 1000 ? (n/1000).toFixed(n < 10000 ? 1 : 0).replace('.0', '') + 'k' : String(n);
    const makeCluster = () => {
      const el = Object.assign(document.createElement('button'), {type:'button', className:'ask many on'});
      el.addEventListener('click', () => { closeSheet(); map.setCenter({lat:+el.dataset.lat, lng:+el.dataset.lng}); map.setZoom(Math.min(17, map.getZoom() + 2)); });
      google.maps.OverlayView.preventMapHitsFrom(el);
      overlay.getPanes().floatPane.append(el); clusterEls.push(el);
      return el;
    };
    // a cluster wears the icon and colour of the most common kind of bubble inside it
    const lookOf = p => (p.free ? 'free' : p.sale ? 'sale' : 'wanted') + (p.ring ? ' ring' : p.meet ? ' meet' : p.sale ? ' camera' : ' ask');
    const commonest = items => {
      const seen = new Map(); let best = null, most = 0;
      items.forEach(i => { const k = lookOf(i.p), n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n > most){ most = n; best = i.p; } });
      return best;
    };
    // colour and tag for when it is; only written when it changes
    const tint = (ask, w) => {
      if (ask.dataset.label === w.label) return;
      ask.dataset.label = w.label;
      if (w.tone) ask.dataset.when = w.tone; else delete ask.dataset.when;
      ask.querySelector('.on-air').lastChild.textContent = w.label;
      ask.setAttribute('aria-label', ask.dataset.name + (w.tone ? ', ' + w.label : ''));
    };
    // a cluster is only coloured when everything in it is on the same side of now
    const toneOfMany = items => {
      const all = items.map(i => whenLook(timeOf(i.p)));
      return all[0].dir && all.every(w => w.dir === all[0].dir) ? all[0].dir + Math.min(...all.map(w => w.level)) : '';
    };
    const dress = (el, p, count, tone) => {
      if (tone) el.dataset.when = tone; else delete el.dataset.when;
      const key = lookOf(p) + ':' + count;
      if (el.dataset.look === key) return;
      el.dataset.look = key;
      const mark = p.ring ? DOORBELL : p.meet ? HEART : p.sale ? CAMERA : null;
      el.classList.toggle('free', !!p.free); el.classList.toggle('sale', !p.free && !!p.sale);
      el.replaceChildren(mark ? mark.cloneNode(true) : document.createTextNode('?'), mk('b', '', count));
    };
    const paint = () => {
      const view = map.getBounds(), z = map.getZoom(), R = z >= 17 ? 0 : z >= 15 ? 40 : 68;
      const active = [];
      shown.forEach(item => {
        const v = visible(item.p) ? heatAt(item.p, hour) : 0;
        item.target = v;
        if (item.p.bubble && v > 0) active.push(item); else if (item.ask) item.ask.classList.remove('on');
      });
      const cells = new Map(), groups = [];
      active.forEach(it => {
        let g = null;
        if (R){
          const gx = Math.floor(it.px / R), gy = Math.floor(it.py / R);
          search: for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++){
            for (const cg of cells.get((gx + dx) + ',' + (gy + dy)) || []) if (Math.hypot(cg.x - it.px, cg.y - it.py) < R){ g = cg; break search; }
          }
          if (!g){ g = {x:it.px, y:it.py, items:[], lat:0, lng:0, sx:0, sy:0}; const k = gx + ',' + gy; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(g); groups.push(g); }
        } else { g = {x:it.px, y:it.py, items:[], lat:0, lng:0, sx:0, sy:0}; groups.push(g); }
        g.items.push(it); g.lat += it.p.lat; g.lng += it.p.lng; g.sx += it.px; g.sy += it.py;
      });
      let top = null, used = 0;
      const mapHeight = $('#gmap').clientHeight;   // measured once: inside the loop it forces a new layout each time
      groups.forEach(g => {
        if (g.items.length === 1){
          const item = g.items[0], p = item.p, ask = item.ask || ensureAsk(item);
          Object.assign(ask.style, {left:item.px + 'px', top:item.py + 'px'});
          tint(ask, whenLook(timeOf(p)));
          ask.classList.add('on');
          // keep the label away from the screen edges
          const y = overlay.getProjection().fromLatLngToContainerPixel(new google.maps.LatLng(p.lat, p.lng)).y;
          if (view && view.contains(p) && y > 210 && y < mapHeight - 190){
            const c = view.getCenter(), d = Math.hypot(p.lat - c.lat(), (p.lng - c.lng())*.62);
            const score = item.target - d*60;
            if (!top || score > top.score) top = {p, score};
          }
        } else {
          const n = g.items.length, el = clusterEls[used++] || makeCluster(), lead = commonest(g.items);
          g.items.forEach(i => { if (i.ask) i.ask.classList.remove('on'); });
          const tone = toneOfMany(g.items);
          dress(el, lead, fmtN(n), tone); el.dataset.lat = g.lat / n; el.dataset.lng = g.lng / n;
          el.setAttribute('aria-label', n + ' snitches here' + (tone ? (tone.startsWith('past') ? ', all in the past' : ', all coming up') : '') + '. Tap to zoom in');
          Object.assign(el.style, {left:(g.sx / n) + 'px', top:(g.sy / n) + 'px', display:''});
        }
      });
      for (let i = used; i < clusterEls.length; i++) clusterEls[i].style.display = 'none';
      animate();
      badge.hidden = !top;
      if (top){
        badge.classList.toggle('tall', !!whenLook(timeOf(top.p)).tone);
        const px = overlay.getProjection().fromLatLngToDivPixel(new google.maps.LatLng(top.p.lat, top.p.lng));
        Object.assign(badge.style, {left:px.x+'px', top:px.y+'px'});
      }
    };

    overlay.draw = function(){
      const proj = this.getProjection(), view = map.getBounds();
      if (!proj || !view) return;
      const sw = view.getSouthWest(), ne = view.getNorthEast(), m = .012;
      const px = (lat,lng) => proj.fromLatLngToDivPixel(new google.maps.LatLng(lat,lng));
      const left = px(sw.lat(), sw.lng()).x - MARGIN, topY = px(ne.lat(), ne.lng()).y - MARGIN;
      const width = px(ne.lat(), ne.lng()).x + MARGIN - left, height = px(sw.lat(), sw.lng()).y + MARGIN - topY;
      origin = {x:left, y:topY};
      canvas.width = Math.ceil(width/SCALE); canvas.height = Math.ceil(height/SCALE);
      Object.assign(canvas.style, {left:left+'px', top:topY+'px', width:width+'px', height:height+'px'});
      SPOTS.forEach(p => {
        const near = p.lat > sw.lat()-m && p.lat < ne.lat()+m && p.lng > sw.lng()-m && p.lng < ne.lng()+m;
        let item = shown.get(p.id);
        if (!near){ if (item){ item.ask?.remove(); shown.delete(p.id); } return; }
        if (!item){ item = make(p); shown.set(p.id, item); }
        const c = px(p.lat, p.lng), r = Math.abs(px(p.lat + .0018*p.size, p.lng).y - c.y);
        Object.assign(item, {x:(c.x-origin.x)/SCALE, y:(c.y-origin.y)/SCALE, r:r/SCALE, px:c.x, py:c.y});
        if (item.ask) Object.assign(item.ask.style, {left:c.x+'px', top:c.y+'px'});
      });
      void $('#gmap').offsetWidth; // so new bubbles fade in
      paint();
    };
    // Heat under the streets. Google gives no way to draw beneath its roads, so in dark mode the near-black ground is cut
    // out of the map tiles (filter #roadsOnly in index.html) and the heat's layer is put behind them. Light mode multiplies
    // instead. Safari may not apply such a filter to map tiles, which would hide the heat, so there it is drawn see-through
    // on top. ?under=1 tries the full effect anyway
    const ua = navigator.userAgent, safari = /AppleWebKit/.test(ua) && !/Chrome\/|Chromium|Edg\//.test(ua) && !/[?&]under=1\b/.test(location.search);
    const underStreets = () => {
      const pane = overlay.getPanes()?.overlayLayer;
      if (!pane || pane.classList.contains('gm-style')) return;   // the local preview's stand-in map has no layers
      const tiles = [...pane.parentElement.children].find(c => c.style.zIndex === '0');
      const dark = !store.prefs.light, cut = dark && !safari && !!tiles && !transportOn;   // transport lines share the heat's layer
      if (tiles) tiles.style.filter = cut ? 'url(#roadsOnly)' : '';
      pane.style.zIndex = cut ? '-1' : '101';
      pane.style.mixBlendMode = dark ? '' : 'multiply';
      pane.style.opacity = dark && !cut && !transportOn ? '.62' : '';
    };
    overlay.onAdd = () => { overlay.getPanes().overlayLayer.append(canvas); overlay.getPanes().floatPane.append(badge); underStreets(); };
    overlay.onRemove = () => { cancelAnimationFrame(frame); shown.forEach(i => i.ask?.remove()); clusterEls.forEach(e => e.remove()); shown.clear(); canvas.remove(); badge.remove(); };
    overlay.setMap(map);
    map.addListener('idle', () => overlay.draw());
    map.addListener('tilesloaded', () => underStreets());
    refresh = paint;
    setTransport = on => {
      map.setOptions({styles:stylesNow()});
      applyLook();
      if (on) loadLines().then(all => { if (!all.length) toast('Could not load the lines. Check your connection.'); all.forEach(l => l.setMap(transportOn ? map : null)); });
      else if (drawn) drawn.then(all => all.forEach(l => l.setMap(null)));
    };
    map.addListener('click', () => { closeSheet(); closeTimer(); closeCities(); });
    theMap = map;
    map.addListener('bounds_changed', () => { if (typeof drawRing === 'function') drawRing(); });
    map.addListener('idle', () => { if (typeof drawRing === 'function') drawRing(); });
    flyTo = (lat, lng, z) => { map.setZoom(z || 15); map.setCenter({lat, lng}); };
    mapCentre = () => { const c = map.getCenter(); return {lat:c.lat(), lng:c.lng()}; };
    redraw = () => overlay.draw();
    applyLook = () => {
      canvas.style.opacity = transportOn ? .35 : store.prefs.soft ? .55 : '';
      map.setOptions({styles:stylesNow(), backgroundColor:store.prefs.light ? '#e9e9ee' : '#08080a'});
      $('#explore').classList.toggle('light', !!store.prefs.light);
      $('#lightRow').setAttribute('aria-checked', !!store.prefs.light);
      underStreets();
    };
    const zoomLook = () => $('#explore').classList.toggle('far', map.getZoom() < 15);
    map.addListener('zoom_changed', zoomLook); map.addListener('idle', zoomLook); zoomLook();
    map.addListener('idle', () => { const c = map.getCenter(); setArea(cityAt(c.lat(), c.lng())); });
    applyLook();
    if (pendingFly){ flyTo(...pendingFly); pendingFly = null; }
    map.addListener('dragstart', closeSheet);
    map.addListener('dragstart', () => { if (typeof ALERTS !== 'undefined' && ALERTS.picking) ALERTS.picking.dragged = true; });
    const me = Object.assign(document.createElement('div'), {className:'me'});
    let here = null;
    const placeMe = () => {
      if (!here || !overlay.getProjection()) return;
      const px = overlay.getProjection().fromLatLngToDivPixel(new google.maps.LatLng(here.lat, here.lng));
      Object.assign(me.style, {left:px.x+'px', top:px.y+'px'});
      overlay.getPanes().floatPane.append(me);
    };
    map.addListener('idle', placeMe);
    goTo = (lat, lng, stay) => {
      if (!inUK(lat, lng))
        return toast('SNITCH only covers the UK for now');
      here = {lat, lng};
      if (!stay) map.panTo(here);
      placeMe();
    };
    showFoundMe();
  };
  window.gm_authFailure = fail;
  const tag = document.createElement('script');
  tag.src = 'https://maps.googleapis.com/maps/api/js?loading=async&callback=initMap&key=' + encodeURIComponent(key);
  tag.onerror = fail;
  document.head.append(tag);
}

function render(h, d = dayAgo){
  closeSheet();
  hour = h; dayAgo = d;
  const live = h === 23 && d === 0, t = String(h).padStart(2,'0') + ':00', dayWord = d ? fmtDay(d) : 'Today';
  $('#day').value = isoDay(dayDate(d));
  $('#time').value = h;
  $('#time').style.setProperty('--p', (h/23*100) + '%');
  $('#time').setAttribute('aria-valuetext', live ? 'Live, ' + t : t);
  $('#timerTitle').textContent = live ? 'Live now' : dayWord + ' at ' + t;
  $('#liveTxt').textContent = live ? 'Live' : (d ? dayDate(d).toLocaleDateString([], {day:'numeric', month:'short'}) : 'Today') + ' ' + t;
  $('#liveTag').classList.toggle('live', live);
  $('#liveBtn').hidden = live;
  $('#clockBtn').setAttribute('aria-label', 'Choose a time, currently ' + (live ? 'live' : dayWord + ' ' + t));
  $('#explore').classList.toggle('live-now', live);
  refresh();
}
$('#time').addEventListener('input', e => render(+e.target.value));
// a year back, and as far ahead as footage can be asked for
$('#day').max = isoDay(dayDate(-AHEAD_DAYS)); $('#day').min = isoDay(dayDate(365));
$('#day').addEventListener('change', e => { if (e.target.value) render(hour, daysAgoOf(e.target.value)); });
// Back to live jumps to the right-hand end of the slider
$('#liveBtn').addEventListener('click', () => { render(23, 0); $('#time').focus({preventScroll:true}); });

// the time overlay: opened by the clock, closed by its X, Escape or a tap on the map
function openTimer(){
  closeSheet();
  $('#timer').hidden = false;
  $('#clockBtn').setAttribute('aria-expanded', 'true');
  $('#time').focus({preventScroll:true});
}
function closeTimer(){
  if ($('#timer').hidden) return;
  const hadFocus = $('#timer').contains(document.activeElement);
  $('#timer').hidden = true;
  $('#clockBtn').setAttribute('aria-expanded', 'false');
  if (hadFocus) $('#clockBtn').focus({preventScroll:true});
}
$('#clockBtn').addEventListener('click', () => $('#timer').hidden ? openTimer() : closeTimer());
$('#timerShut').addEventListener('click', closeTimer);
addEventListener('keydown', e => { if (e.key === 'Escape') closeTimer(); });

var next = 'explore';   // where the rules page leads
var startAt = 'explore'; // where the visit was heading when it was opened
var agreed = false;     // rules accepted (kept for the browser session where storage allows)
var lastRoute = null;
function show(){
  const h = location.hash.slice(1);
  let seen = agreed; try { seen = seen || sessionStorage.getItem('snitchTerms') === TERMS_VERSION; } catch (e) {}
  const SUBS = ['saved','mine','buys','alerts','settings','results','activity','rules','privacy','terms','signin','inbox','thread','compose','blocked','report','moderate','notices','live','golive','watch','data','storage','invite','feedback','pilot','stop','setup'];
  const id = SUBS.includes(h) ? 'sub' : ['landing','welcome','explore','submit','find','account','wallet'].includes(h) ? h : 'landing';
  // nobody sees the map before accepting the rules, including from a shared or bookmarked link
  if (!seen && !['landing', 'welcome'].includes(id) && !['rules', 'privacy', 'terms', 'storage', 'stop', 'setup'].includes(h)){
    next = h; location.replace('#welcome'); return;
  }
  if (id === 'explore') findMeOnce();
  // the landing and rules pages cover the map, so the map still loads behind them
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === id || (s.id === 'explore' && (id === 'welcome' || id === 'landing'))));
  $$('.screen').forEach(s => { s.inert = s.id !== id; });
  $('#accept').checked = seen;
  if (id === 'welcome') $('#welcome').scrollTop = 0;
  if (id === 'landing'){ $('#landing').scrollTop = 0; paintLanding(); landingGlow(); }
  $('#enterTxt').textContent = next === 'signin' ? 'I understand, sign up' : 'I understand, show the map';
  if (id === 'sub') renderSub(h);
  if (id === 'account') renderAccount();
  if (id === 'wallet') renderWallet();
  if (id === 'submit') renderSubmit(); else replyTo = null;
  if (id === 'sub') $('#sub').setAttribute('aria-label', $('#subTitle').textContent);
  if (lastRoute !== null && lastRoute !== h && id !== 'explore'){
    const title = $('#' + id + ' h1');
    if (title){ title.tabIndex = -1; title.focus({preventScroll:true}); }
  }
  lastRoute = h;
}
// the landing page: sign up or look around. The rules are accepted once, on the way to either.
function paintLanding(){
  const member = !!BACKEND.user();
  $('#signUp').hidden = member; $('#guestNote').hidden = member;
  $('#asGuest').textContent = member ? 'Open the map' : 'View the map as a guest';
  $('#asGuest').className = member ? 'cta' : 'ghost';   // one filled button: whichever is the main action
}
const leaveLanding = to => {
  let ok = agreed; try { ok = ok || sessionStorage.getItem('snitchTerms') === TERMS_VERSION; } catch (e) {}
  next = to; location.hash = ok ? to : 'welcome';
};
// someone new sets their alert area first, and gives their email as part of that
$('#signUp').addEventListener('click', () => leaveLanding(typeof wantsSetup === 'function' && wantsSetup() ? 'explore' : 'signin'));
$('#asGuest').addEventListener('click', () => { const to = startAt; startAt = 'explore'; leaveLanding(to); });
BACKEND.ready.then(paintLanding).catch(() => {});
$('#accept').addEventListener('change', () => {
  $('#accept').removeAttribute('aria-invalid');
  $('#acceptErr').hidden = true;
});
$('#enter').addEventListener('click', () => {
  if (!$('#accept').checked){
    $('#accept').setAttribute('aria-invalid', 'true');
    $('#acceptErr').hidden = false;
    // scroll only the landing page (scrollIntoView would also move the clipped page behind it)
    const w = $('#welcome'), r = $('#acceptRow').getBoundingClientRect(), box = w.getBoundingClientRect();
    w.scrollTo({top:w.scrollTop + r.top - box.top - (box.height - r.height)/2, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    $('#accept').focus({preventScroll:true});
    return;
  }
  agreed = true;
  recordTerms();
  try { sessionStorage.setItem('snitchTerms', TERMS_VERSION); } catch (e) {}
  const to = next; next = 'explore';
  location.hash = to;
});
$$('[data-go]').forEach(b => b.addEventListener('click', () => location.hash = b.dataset.go));
addEventListener('hashchange', show);

// Desktop: these pages present as a card over the dimmed map; clicking the
// scrim outside the card, or Escape, dismisses it the same way the close
// button does. The landing page has no scrim click because accepting the
// rules isn't optional, and a back button already exists for the rest.
$$('.screen.page .pagecard').forEach(card => {
  const page = card.closest('.screen.page');
  if (page.id === 'welcome') return;
  page.addEventListener('pointerdown', e => { if (e.target === page) location.hash = 'explore'; });
});
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const open = $('.screen.page.on:not(#welcome)');
  if (open) location.hash = 'explore';
});

$$('.option > .hit').forEach(b => b.addEventListener('click', () => {
  const card = b.parentElement;
  card.parentElement.querySelectorAll('.option').forEach(c => {
    c.classList.toggle('sel', c === card);
    c.querySelector('.hit').setAttribute('aria-pressed', c === card);
  });
}));

$$('[data-toast]').forEach(b => b.addEventListener('click', () => toast(b.dataset.toast)));

// ?t=18:00 opens the timeline at that hour
const q = /^([01]\d|2[0-3])(:|$)/.exec(new URLSearchParams(location.search).get('t') || '');
if (q) $('#time').value = +q[1];
const dq = Math.min(365, Math.max(0, +new URLSearchParams(location.search).get('d') || 0));   // ?d=3 opens three days back
// Every visit opens on the landing page while the map loads behind it, even from a bookmark or shared link.
// Only the app's own addresses are replaced: a sign-in link carries its token here and must be left alone.
{
  const h = location.hash.slice(1);
  if (/^(welcome|explore|submit|find|account|wallet|saved|mine|buys|alerts|settings|results|activity|rules|privacy|terms|signin|inbox|thread|compose|blocked|report|moderate|notices|live|data|invite|feedback|pilot)$/.test(h)){
    if (h !== 'welcome') startAt = h;
    history.replaceState(null, '', location.pathname + location.search + '#landing');
  }
}
show(); render(+$('#time').value, dq);
{
  const dlId = new URLSearchParams(location.search).get('spot'), dl = dlId ? spotById(+dlId) : null;
  if (dl){ flyTo(dl.lat, dl.lng, 16); setTimeout(() => openSheet(dl), 400); }
}
loadGoogleMap(window.SNITCH_MAPS_KEY);

// installed app and offline shell (not on the local preview, unless asked for with ?sw=1)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || /[?&]sw=1/.test(location.search)))
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline shell', e.message));
if (!navigator.onLine) $('#nomap').textContent = 'You are offline. The map needs a connection.';
