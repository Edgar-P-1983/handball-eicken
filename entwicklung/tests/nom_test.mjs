import w from '../../worker/src/index.js';
const R = [
 {name:'Bäckerei Schulte', display_name:'x', lat:'52.1', lon:'8.3', address:{road:'Hauptstraße', house_number:'1', suburb:'Neuenkirchen', town:'Melle', postcode:'49326'}},
 {name:'Eicken-Bruche', display_name:'Eicken-Bruche, Melle, Deutschland', lat:'52.21', lon:'8.37', address:{suburb:'Eicken-Bruche', town:'Melle', postcode:'49328'}},
 {name:'', display_name:'Musterweg 5, Melle', lat:'52.3', lon:'8.4', address:{road:'Musterweg', house_number:'5', town:'Melle', postcode:'49324'}},
 {name:'Melle', display_name:'Melle, Landkreis Osnabrück, Niedersachsen, Deutschland', lat:'52.0', lon:'8.0', address:{town:'Melle'}},
];
globalThis.fetch = async u => String(u).includes('nominatim') ? new Response(JSON.stringify(R)) : new Response('{}', {status: 500});
const r = await w.fetch(new Request('https://x/geocode?q=Melle', {headers: {Origin: 'https://edgar-p-1983.github.io'}}), {});
console.log(JSON.stringify(await r.json(), null, 1));
