// Lumen – AI-generator: Claude skriver GLSL-shadere ut fra en beskrivelse på norsk.
import Anthropic from '@anthropic-ai/sdk';
import { PALETTES } from '../shared/model.js';

const MODEL = 'claude-opus-5-5';

const SYSTEM = `Du er shader-kunstner for Lumen, et projeksjonsmapping-program brukt på konserter (kirker, scener).
Du skriver GLSL ES 3.00 fragment-shadere som rendres i sanntid (60 fps) og projiseres på fysiske objekter.

Koden din limes inn ETTER denne headeren, som allerede finnes (ikke gjenta den, ikke skriv #version/precision/uniforms/out):

uniform vec2 u_res;        // oppløsning i piksler
uniform float u_time;      // tid i sekunder, allerede skalert med brukerens hastighets-slider – bruk den direkte
uniform float u_aspect;    // bredde/høyde for flaten
uniform float u_scale;     // 0..1 fra brukerens Skala-slider – styr mønsterstørrelse/antall med denne
uniform float u_intensity; // 0..1 – brukes allerede av finish(), du trenger normalt ikke bruke den
uniform float u_audio;     // 0..1 lydnivå (0 når lyd er av)
uniform float u_beat;      // 0..1, hopper til 1 på beat og faller raskt
uniform vec3 u_pal[5];     // brukerens fargepalett fra mørk (0) til lys (4)
out vec4 o;
vec3 pal(float t);         // palettfarge, t 0..1 (0 = mørkeste, 1 = lyseste). pal(0.25*k) gir nøyaktig u_pal[k].
float hash(vec2 p); vec2 hash22(vec2 p); float hash3(vec3 p);
float noise(vec3 x);       // verdi-støy 0..1
float fbm(vec3 p);         // 5 oktaver, 0..1
float fbm3(vec3 p);        // 3 oktaver, 0..1 (billigere)
vec3 finish(vec3 c);       // bruker intensitet, lyd og dithering – kall alltid denne til slutt

Krav:
- Skriv eventuelle hjelpefunksjoner og så void main(). Avslutt med: o = vec4(finish(col), 1.0);
- vec2 uv = gl_FragCoord.xy / u_res; uv.y = 0 er TOPPEN av flaten (y peker nedover). Bruk vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0) for koordinater uten forvrengning.
- Hent ALLE farger fra pal(), så brukerens palettvalg virker. Foreslå også hvilken palett som passer best.
- Bakgrunn skal være mørk: svart betyr «ikke lys» på en prosjektor. La motivet lyse.
- Animasjonen skal være myk, sømløs og kunne gå i timevis uten hopp. Ingen raske blink eller stroboskop (publikum kan ha epilepsi). u_beat kan gi milde pulser.
- Ytelse: maks ca. 8 kall til fbm/fbm3 per piksel, løkker med konstante grenser og maks 64 iterasjoner totalt, ingen teksturer, ingen tekst.
- Kun gyldig GLSL ES 3.00: float-literaler med punktum (1.0), ingen implisitt int→float, ingen rekursjon, ikke omdefiner navnene i headeren.`;

const SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Kort norsk navn, maks 22 tegn' },
    palette: { type: 'string', enum: Object.keys(PALETTES), description: 'Palett som passer best' },
    description: { type: 'string', description: 'Én setning på norsk om hva shaderen viser' },
    code: { type: 'string', description: 'GLSL-koden (hjelpefunksjoner + main), uten header' },
  },
  required: ['name', 'palette', 'description', 'code'],
  additionalProperties: false,
};

export function createAI(getKey) {
  function client() {
    const key = getKey();
    return key ? new Anthropic({ apiKey: key }) : new Anthropic(); // ellers ANTHROPIC_API_KEY / ant-profil
  }

  // prompt: ønsket; base: eksisterende {code, name} som skal justeres; error: kompilatorfeil som skal rettes
  async function generate({ prompt, base, error }) {
    let user;
    if (error && base) {
      user = `Shaderen under ga denne kompileringsfeilen i WebGL2:\n${error}\n\nRett feilen og behold uttrykket. Opprinnelig ønske: «${prompt}»\n\nKode:\n${base.code}`;
    } else if (base) {
      user = `Her er en eksisterende shader («${base.name}»):\n${base.code}\n\nJuster den slik: «${prompt}». Behold det som fungerer, endre det som trengs.`;
    } else {
      user = `Lag en shader for dette: «${prompt}»`;
    }
    const stream = client().beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: user }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Forespørselen ble avvist. Prøv en annen beskrivelse.');
    if (msg.stop_reason === 'max_tokens') throw new Error('Svaret ble for langt. Prøv en enklere beskrivelse.');
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const out = JSON.parse(text);
    out.code = String(out.code).replace(/^\s*#version.*$/m, '').replace(/^\s*precision .*;$/m, '');
    return out;
  }

  function explain(e) {
    if (e instanceof Anthropic.AuthenticationError) return 'API-nøkkelen er ugyldig. Trykk «Nøkkel» i AI-boksen for å legge inn en ny.';
    if (e instanceof Anthropic.PermissionDeniedError) return 'Nøkkelen har ikke tilgang til modellen.';
    if (e instanceof Anthropic.RateLimitError) return 'For mange forespørsler akkurat nå – vent litt og prøv igjen.';
    if (e instanceof Anthropic.BadRequestError) return 'Forespørselen ble avvist: ' + e.message;
    if (e instanceof Anthropic.APIConnectionError) return 'Får ikke kontakt med Claude. Er maskinen koblet til internett?';
    if (e instanceof Anthropic.APIError) return `Feil fra Claude (${e.status}): ${e.message}`;
    if (/credentials|apiKey|authToken/i.test(String(e?.message))) return 'Ingen API-nøkkel er lagt inn ennå.';
    return String(e?.message || e);
  }

  return { generate, explain };
}
