/**
 * js/game/signLogos.js
 *
 * Canvas drawings of the real signs on downtown Bowling Green's storefronts, read off Google Street View
 * (colours, lettering style, the little marks). Each entry is { match, draw(g, W, H, text) } drawn into a
 * W x H sign cell by realBuildings.js. `match` is tested against the lower-cased sign text with punctuation
 * stripped. These are approximations drawn from memory of the photos, not the artwork itself.
 */

const SANS = (w, s) => `${w} ${s}px Arial, Helvetica, sans-serif`;
const SERIF = (w, s, st = '') => `${st} ${w} ${s}px Georgia, "Times New Roman", serif`.trim();
const SCRIPT = (s) => `italic 700 ${s}px "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive`;

// while a sign is drawn `bare` (letters mounted straight on the wall), its background is the wall's colour
let BG = null;
function fill(g, W, H, c) { if (BG === 'transparent') return; g.fillStyle = BG || c; g.fillRect(0, 0, W, H); }   // bare letters: the wall shows through

/** Text that shrinks until it fits `maxW`; returns the size used. */
function fit(g, txt, fontOf, size, maxW) {
    g.font = fontOf(size);
    while (g.measureText(txt).width > maxW && size > 10) g.font = fontOf(--size);
    return size;
}

function centred(g, txt, x, y, font, color) {
    g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(txt, x, y);
}

function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function oval(g, cx, cy, rx, ry) { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); }

/** Letter-spaced caps (canvas letterSpacing isn't everywhere). */
function spaced(g, txt, cx, cy, font, color, gap) {
    g.font = font; g.fillStyle = color; g.textBaseline = 'middle'; g.textAlign = 'left';
    let w = 0;
    for (const ch of txt) w += g.measureText(ch).width + gap;
    w -= gap;
    let x = cx - w / 2;
    for (const ch of txt) { g.fillText(ch, x, cy); x += g.measureText(ch).width + gap; }
}

/** Draws in a virtual W x (W / aspect) box squeezed into the H tall cell, for a sign shown at `aspect` (width / height)
 *  when its cell's shape is another: what's drawn comes out unstretched. Returns the virtual height. */
function asShown(g, W, H, aspect) {
    const vh = W / aspect;
    g.scale(1, H / vh);
    return vh;
}

export const LOGOS = [
    // ---- McDonald's on East Wooster (buildingModels.js `mcdonalds`): these come before the plain McDonald's band below ----
    {   // the pole sign's cabinet: red, a darker rim, McDonald's in white over BILLIONS AND BILLIONS SERVED in yellow
        match: 'mcdonalds billions',
        draw(g, W, H) {
            fill(g, W, H, '#c8102e');
            g.strokeStyle = '#8a0b1f'; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, H - 10);
            g.strokeStyle = '#f4f1ea'; g.lineWidth = 3; g.strokeRect(14, 14, W - 28, H - 28);
            const s = fit(g, "McDonald's", (p) => SANS(900, p), 78, W - 70);
            g.lineJoin = 'round'; g.strokeStyle = '#6a0a18'; g.lineWidth = 6;
            g.font = SANS(900, s); g.textAlign = 'center'; g.textBaseline = 'middle';
            g.strokeText("McDonald's", W / 2, H * 0.4);
            centred(g, "McDonald's", W / 2, H * 0.4, SANS(900, s), '#f8f6f0');
            spaced(g, 'BILLIONS AND BILLIONS SERVED', W / 2, H * 0.77, SANS(800, 22), '#ffc72c', 2);
        }
    },
    {   // the channel letters over the front: white faces, a dark grey return round each letter (drawn bare)
        match: 'mcdonalds letters',
        draw(g, W, H) {
            fill(g, W, H, '#b89a78');
            const s = fit(g, "McDonald's", (p) => SANS(900, p), 84, W - 24);
            g.font = SANS(900, s); g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineJoin = 'round'; g.strokeStyle = '#3c3a38'; g.lineWidth = 9;
            g.strokeText("McDonald's", W / 2, H / 2 + 3);
            centred(g, "McDonald's", W / 2, H / 2 + 3, SANS(900, s), '#f6f4ee');
        }
    },
    {   // "Welcome" in yellow letters standing on the entrance canopy
        match: 'mcd welcome',
        draw(g, W, H) {
            fill(g, W, H, '#7a7c7e');
            const s = fit(g, 'Welcome', (p) => SANS(800, p), 78, W - 30);
            g.font = SANS(800, s); g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineJoin = 'round'; g.strokeStyle = '#8a6a10'; g.lineWidth = 4;
            g.strokeText('Welcome', W / 2, H / 2 + 3);
            centred(g, 'Welcome', W / 2, H / 2 + 3, SANS(800, s), '#ffc72c');
        }
    },
    {   // the street number on the vestibule glass
        match: 'mcd number',
        draw(g, W, H) {
            fill(g, W, H, '#3f5870');
            centred(g, '1470', W / 2, H / 2 + 3, SANS(800, 62), '#f2f2f2');
        }
    },
    {   // the LED message board on the pole: a dot grid, "Save money with the app", fries and a burger
        match: 'mcd app board',
        draw(g, W, H) {
            g.save();
            const V = asShown(g, W, H, 1.45);
            g.fillStyle = '#e9ecef'; g.fillRect(0, 0, W, V);
            g.fillStyle = '#cfd4d8';
            for (let y = 4; y < V; y += 8) for (let x = 4; x < W; x += 8) g.fillRect(x, y, 3, 3);
            g.fillStyle = '#1b1b1d'; g.fillRect(0, 0, W, 12); g.fillRect(0, V - 22, W, 22); g.fillRect(0, 0, 12, V); g.fillRect(W - 12, 0, 12, V);
            g.strokeStyle = '#2a2a2c'; g.lineWidth = 6; roundRect(g, W * 0.18, V * 0.1, W * 0.64, V * 0.62, 18); g.stroke();   // the phone
            centred(g, 'Save money', W / 2, V * 0.22, SANS(800, 40), '#222222');
            centred(g, 'with the app', W / 2, V * 0.32, SANS(800, 40), '#222222');
            // fries
            g.fillStyle = '#ffc72c';
            for (let k = 0; k < 7; k++) g.fillRect(W * 0.3 + k * 11, V * 0.42 - (k % 3) * 8, 7, 60);
            g.fillStyle = '#da291c'; g.beginPath(); g.moveTo(W * 0.27, V * 0.5); g.lineTo(W * 0.47, V * 0.5); g.lineTo(W * 0.44, V * 0.68); g.lineTo(W * 0.3, V * 0.68); g.closePath(); g.fill();
            // burger
            g.fillStyle = '#c47a2c'; oval(g, W * 0.62, V * 0.53, 58, 22); g.fill();
            g.fillStyle = '#4a2a14'; g.fillRect(W * 0.62 - 60, V * 0.56, 120, 12);
            g.fillStyle = '#e8b830'; g.fillRect(W * 0.62 - 56, V * 0.6, 112, 6);
            g.fillStyle = '#b8742a'; g.fillRect(W * 0.62 - 56, V * 0.63, 112, 14);
            centred(g, 'watchfire', W / 2, V - 11, SANS(700, 14), '#9a9a9a');
            g.restore();
        }
    },
    {   // the poster in the right-hand window: a red Order Ahead header, a Big Mac and a Coke Zero
        match: 'mcd order ahead',
        draw(g, W, H) {
            g.save();
            const V = asShown(g, W, H, 1.4);
            g.fillStyle = '#f3efe6'; g.fillRect(0, 0, W, V);
            g.fillStyle = '#da291c'; g.fillRect(0, 0, W, V * 0.3);
            centred(g, 'Order Ahead', W * 0.42, V * 0.08, SANS(800, 30), '#ffffff');
            g.font = SANS(600, 15); g.fillStyle = '#ffffff'; g.textAlign = 'left';
            ['Exclusive deals', 'Earn free food', 'Download the app'].forEach((t, i) => g.fillText(t, W * 0.24, V * (0.15 + i * 0.045)));
            g.fillStyle = '#111'; g.fillRect(W * 0.06, V * 0.06, 50, 50);   // QR code
            g.fillStyle = '#fff'; for (let k = 0; k < 9; k++) g.fillRect(W * 0.06 + (k * 17) % 44, V * 0.06 + ((k * 29) % 44), 6, 6);
            // burger and fries on the left, the cup on the right
            g.fillStyle = '#c47a2c'; oval(g, W * 0.4, V * 0.6, 90, 34); g.fill();
            g.fillStyle = '#5a3418'; g.fillRect(W * 0.4 - 92, V * 0.64, 184, 18);
            g.fillStyle = '#7bb342'; g.fillRect(W * 0.4 - 88, V * 0.69, 176, 7);
            g.fillStyle = '#5a3418'; g.fillRect(W * 0.4 - 90, V * 0.72, 180, 16);
            g.fillStyle = '#c98a3c'; g.fillRect(W * 0.4 - 86, V * 0.77, 172, 18);
            g.fillStyle = '#ffc72c'; for (let k = 0; k < 6; k++) g.fillRect(W * 0.1 + k * 9, V * 0.74, 6, 46);
            g.fillStyle = '#e8e4dc'; g.beginPath(); g.moveTo(W * 0.72, V * 0.42); g.lineTo(W * 0.9, V * 0.42); g.lineTo(W * 0.87, V * 0.95); g.lineTo(W * 0.75, V * 0.95); g.closePath(); g.fill();
            g.fillStyle = '#e41e2b'; g.fillRect(W * 0.735, V * 0.55, W * 0.15, V * 0.16);
            centred(g, 'Coca-Cola', W * 0.81, V * 0.6, SCRIPT(20), '#ffffff');
            centred(g, 'ZERO SUGAR', W * 0.81, V * 0.67, SANS(800, 11), '#ffffff');
            g.restore();
        }
    },
    {   // ACE Hardware: red rounded badge with white ACE, "Hardware" in script-ish dark lettering on white
        match: 'ace hardware',
        draw(g, W, H) {
            fill(g, W, H, '#f6f4ee');
            g.fillStyle = '#d4202a'; roundRect(g, 18, 12, 150, H - 24, 14); g.fill();
            centred(g, 'ACE', 93, H / 2 + 2, SANS(900, 54), '#ffffff');
            const s = fit(g, 'Hardware', (p) => SANS(800, p), 56, W - 210);
            centred(g, 'Hardware', 190 + (W - 210) / 2, H / 2 + 3, SANS(800, s), '#2b2b2e');
        }
    },
    {   // Qdoba: dark navy with the orange wordmark, "MEXICAN EATS" under it
        match: 'qdoba',
        draw(g, W, H) {
            fill(g, W, H, '#1c2a46');
            centred(g, 'QDOBA', W / 2, H / 2 - 8, SANS(900, 56), '#f58a1f');
            spaced(g, 'MEXICAN EATS', W / 2, H - 20, SANS(700, 17), '#e9e2d0', 4);
        }
    },
    {   // D.P. Dough: red and white oval on black, "We Deliver Crazy Late"
        match: 'dp dough',
        draw(g, W, H) {
            fill(g, W, H, '#141414');
            g.fillStyle = '#d9261c'; oval(g, W / 2 - 70, H / 2 - 6, 96, 30); g.fill();
            g.strokeStyle = '#f4f0e6'; g.lineWidth = 3; oval(g, W / 2 - 70, H / 2 - 6, 90, 25); g.stroke();
            centred(g, 'D.P. Dough', W / 2 - 70, H / 2 - 5, SANS(900, 28), '#ffffff');
            centred(g, 'The Original Calzone Company', W / 2 + 120, H / 2 - 5, SERIF(700, 20, 'italic'), '#f4f0e6');
            centred(g, 'WE DELIVER CRAZY LATE', W / 2, H - 10, SANS(800, 13), '#d9d2c0');
        }
    },
    {   // Kabob it: silver corrugated panel, big blue brush script
        match: 'kabob it',
        draw(g, W, H) {
            fill(g, W, H, '#b7bcc0');
            g.strokeStyle = '#9ca2a6'; g.lineWidth = 2;
            for (let x = 8; x < W; x += 14) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
            g.save(); g.translate(W / 2, H / 2 + 2); g.rotate(-0.04);
            centred(g, 'Kabob it', 0, 0, SCRIPT(70), '#1f9ad6');
            g.restore();
        }
    },
    {   // Insomnia Cookies: maroon, white round mark, lower-case wordmark
        match: 'insomnia cookies',
        draw(g, W, H) {
            fill(g, W, H, '#8b1d44');
            g.fillStyle = '#ffffff'; oval(g, 52, H / 2, 26, 26); g.fill();
            g.fillStyle = '#8b1d44'; oval(g, 60, H / 2 - 4, 16, 18); g.fill();
            const s = fit(g, 'insomnia cookies', (p) => SANS(800, p), 48, W - 120);
            centred(g, 'insomnia cookies', 96 + (W - 120) / 2, H / 2 + 2, SANS(800, s), '#ffffff');
        }
    },
    {   // Biggby Coffee: the red block B, white stacked BIGGBY / COFFEE
        match: 'biggby',
        draw(g, W, H) {
            fill(g, W, H, '#8a5a42');
            g.fillStyle = '#c8202f'; g.fillRect(70, 10, 70, H - 20);
            centred(g, 'B', 105, H / 2 + 3, SERIF(900, 66), '#ffffff');
            centred(g, 'BIGGBY', 300, H / 2 - 17, SANS(900, 38), '#ffffff');
            centred(g, 'COFFEE', 300, H / 2 + 22, SANS(900, 34), '#ffffff');
        }
    },
    {   // Domino's: white, the blue and red domino, blue name
        match: 'dominos',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            g.save(); g.translate(58, H / 2); g.rotate(Math.PI / 4);
            g.fillStyle = '#0b66b3'; g.fillRect(-20, -20, 20, 40);
            g.fillStyle = '#e31837'; g.fillRect(0, -20, 20, 40);
            g.fillStyle = '#fff';
            for (const [dx, dy] of [[-12, -10], [-12, 10], [10, -10], [10, 0], [10, 10]]) { g.beginPath(); g.arc(dx, dy, 3.6, 0, 6.3); g.fill(); }
            g.restore();
            centred(g, "Domino's", 290, H / 2 + 2, SANS(900, 56), '#0b66b3');
        }
    },
    {   // Sterling's Amish Pie: black with cream script and a horse-drawn buggy mark
        match: 'sterlings amish',
        draw(g, W, H) {
            fill(g, W, H, '#121212');
            g.fillStyle = '#e8dfc8';
            for (const ox of [38, 80]) {                       // two horse heads
                g.beginPath(); g.ellipse(ox, H / 2 + 4, 14, 20, -0.5, 0, 6.3); g.fill();
                g.beginPath(); g.moveTo(ox - 4, H / 2 - 12); g.lineTo(ox + 8, H / 2 - 30); g.lineTo(ox + 12, H / 2 - 8); g.fill();
            }
            centred(g, "Sterling's", 290, H / 2 - 8, SCRIPT(54), '#e8dfc8');
            spaced(g, 'AMISH PIE', 290, H - 18, SANS(700, 17), '#e8dfc8', 5);
        }
    },
    {   // Waddington Jewelers: warm cream, flowing script over spaced capitals
        match: 'waddington',
        draw(g, W, H) {
            fill(g, W, H, '#ece4cc');
            centred(g, 'Waddington', W / 2 - 100, H / 2 - 4, SCRIPT(44), '#2b2a28');
            spaced(g, 'JEWELERS', W / 2 + 118, H / 2 + 6, SERIF(700, 22), '#2b2a28', 5);
        }
    },
    {   // Sutter's: teal wall, big white capitals
        match: 'sutters',
        draw(g, W, H) {
            fill(g, W, H, '#3f9b94');
            spaced(g, "SUTTER'S", W / 2, H / 2 + 2, SANS(500, 62), '#f4f7f4', 8);
        }
    },
    {   // Samb's: cream, black Victorian capitals
        match: 'sambs',
        draw(g, W, H) {
            fill(g, W, H, '#ece6d8');
            centred(g, "SAMB'S", W / 2, H / 2 + 2, SERIF(900, 64), '#1c1b1a');
            g.strokeStyle = '#1c1b1a'; g.lineWidth = 2;
            g.beginPath(); g.moveTo(40, 14); g.lineTo(W - 40, 14); g.moveTo(40, H - 14); g.lineTo(W - 40, H - 14); g.stroke();
        }
    },
    {   // Vice Video: black oval, orange rim, neon lettering
        match: 'vice video',
        draw(g, W, H) {
            fill(g, W, H, '#23232a');
            g.fillStyle = '#0d0d10'; oval(g, W / 2, H / 2, 170, 38); g.fill();
            g.strokeStyle = '#ef6a2a'; g.lineWidth = 5; oval(g, W / 2, H / 2, 170, 38); g.stroke();
            centred(g, 'VICE', W / 2 - 40, H / 2 - 4, SANS(900, 36), '#ff7a2f');
            centred(g, 'Video', W / 2 + 62, H / 2 + 4, SCRIPT(40), '#ffd34a');
        }
    },
    {   // Coyote Trading: grey awning lettering with a coyote swish
        match: 'coyote',
        draw(g, W, H) {
            fill(g, W, H, '#4a4a52');
            centred(g, 'COYOTE', W / 2, H / 2 - 8, SERIF(700, 46), '#f2efe8');
            spaced(g, 'TRADING & JEWELRY', W / 2, H - 18, SANS(600, 15), '#d8d4c8', 3);
        }
    },
    {   // Pisanello's Pizza: red-and-white stripes behind a white plate
        match: 'pisanello',
        draw(g, W, H) {
            for (let x = 0; x < W; x += 36) { g.fillStyle = (x / 36) % 2 ? '#f3efe4' : '#bf2a2a'; g.fillRect(x, 0, 36, H); }
            g.fillStyle = '#f7f3e8'; roundRect(g, 60, 12, W - 120, H - 24, 10); g.fill();
            centred(g, "Pisanello's Pizza", W / 2, H / 2 + 2, SERIF(800, 40, 'italic'), '#8a1f1f');
        }
    },
    {   // The Loonar Station: purple, pink neon, a crescent
        match: 'loonar station',
        draw(g, W, H) {
            fill(g, W, H, '#5b2a78');
            g.fillStyle = '#f6e7ff'; oval(g, 46, H / 2, 24, 24); g.fill();
            g.fillStyle = '#5b2a78'; oval(g, 56, H / 2 - 4, 22, 22); g.fill();
            const s = fit(g, 'THE LOONAR STATION', (p) => SANS(900, p), 40, W - 110);
            centred(g, 'THE LOONAR STATION', 82 + (W - 110) / 2 + 12, H / 2 + 2, SANS(900, s), '#ff9ad8');
        }
    },
    {   // Lulu's Place: white with red script
        match: 'lulus place',
        draw(g, W, H) {
            fill(g, W, H, '#f2eee2');
            centred(g, "Lulu's Place", W / 2, H / 2 + 2, SCRIPT(58), '#b02a2e');
        }
    },
    {   // McKenzie's Flower Basket: green awning, cream serif
        match: 'flower basket',
        draw(g, W, H) {
            fill(g, W, H, '#1d6a3c');
            g.fillStyle = '#f2d86a'; oval(g, 44, H / 2, 18, 18); g.fill();
            centred(g, "McKenzie's", 280, H / 2 - 12, SERIF(700, 34, 'italic'), '#f4ead0');
            centred(g, 'FLOWER BASKET', 280, H / 2 + 20, SANS(800, 24), '#f4ead0');
        }
    },
    {   // Vineyard Church: pale plate, black cross
        match: 'vineyard church',
        draw(g, W, H) {
            fill(g, W, H, '#e9e1cc');
            g.fillStyle = '#1b1b1b'; g.fillRect(36, 16, 10, H - 32); g.fillRect(22, 30, 38, 10);
            centred(g, 'Vineyard Church', 270, H / 2 - 6, SERIF(700, 34), '#1b1b1b');
            centred(g, 'in B.G.', 270, H / 2 + 24, SERIF(600, 20, 'italic'), '#444');
        }
    },
    {   // Juniper: white, thin black wordmark
        match: 'juniper',
        draw(g, W, H) {
            fill(g, W, H, '#fbfaf6');
            spaced(g, 'juniper', W / 2, H / 2 + 2, SANS(300, 56), '#1d1d22', 6);
        }
    },
    {   // Myla: wood panel, white capitals
        match: 'myla',
        draw(g, W, H) {
            fill(g, W, H, '#51473d');
            spaced(g, 'MYLA', W / 2, H / 2 - 4, SANS(500, 46), '#f2efe6', 14);
            spaced(g, 'MALL CLUB', W / 2, H - 16, SANS(500, 14), '#cfc8b8', 6);
        }
    },
    {   // Edward Jones: dark green, white
        match: 'edward jones',
        draw(g, W, H) {
            fill(g, W, H, '#0e5c3b');
            centred(g, 'Edward Jones', W / 2, H / 2 + 2, SANS(700, 50), '#ffffff');
        }
    },
    {   // The Clay Pot: chalky black, white brush script
        match: 'clay pot',
        draw(g, W, H) {
            fill(g, W, H, '#1c1c1e');
            centred(g, 'the clay pot', W / 2, H / 2 + 2, SCRIPT(54), '#f2efe6');
        }
    },
    {   // The Sanctuary tattoo studio: white script on glass-black
        match: 'sanctuary',
        draw(g, W, H) {
            fill(g, W, H, '#ecebe6');
            centred(g, 'The Sanctuary', W / 2, H / 2 + 2, SCRIPT(56), '#2a2a2e');
        }
    },
    {   // A Cut Above: black awning, silver script
        match: 'cut above',
        draw(g, W, H) {
            fill(g, W, H, '#202024');
            centred(g, 'A Cut Above', W / 2, H / 2 + 2, SCRIPT(56), '#e4e4e8');
        }
    },
    {   // Kalifornia Glow Suites: black with pink script
        match: 'kalifornia glow',
        draw(g, W, H) {
            fill(g, W, H, '#161416');
            centred(g, 'Kalifornia Glow', W / 2, H / 2 - 8, SCRIPT(46), '#f08cc0');
            spaced(g, 'SUITES', W / 2, H - 18, SANS(600, 16), '#f4d8e8', 8);
        }
    },
    {   // Guajillo's Cocina Mexicana
        match: 'guajillo',
        draw(g, W, H) {
            fill(g, W, H, '#7a1f1a');
            centred(g, "Guajillo's", W / 2, H / 2 - 10, SERIF(800, 42, 'italic'), '#f6e0a0');
            spaced(g, 'COCINA MEXICANA', W / 2, H - 18, SANS(700, 15), '#f6e0a0', 4);
        }
    },
    {   // Civista Bank
        match: 'civista',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            g.fillStyle = '#0d6a47'; roundRect(g, 18, 14, 66, H - 28, 10); g.fill();
            centred(g, 'C', 51, H / 2 + 2, SANS(900, 50), '#9bd04a');
            centred(g, 'Civista Bank', 290, H / 2 + 2, SANS(800, 46), '#0d6a47');
        }
    },
    {   // Market Square
        match: 'market square',
        draw(g, W, H) {
            fill(g, W, H, '#cdb98f');
            spaced(g, 'MARKET SQUARE', W / 2, H / 2, SERIF(700, 40), '#3b2d20', 3);
        }
    },
    // ---- Wooster Street chains and shops -------------------------------------------------------------------------
    {   // Taco Bell: purple, white wordmark, the bell. Tall: the pole sign's white panel (bell box over TACO BELL), or
        // drawn bare the building's bell alone under its white arch
        match: 'taco bell',
        draw(g, W, H) {
            if (H > W) {
                const bell = (cx, cy, s) => {
                    g.fillStyle = '#8e1f7a'; g.beginPath(); g.moveTo(cx - s, cy + s * 0.55);
                    g.quadraticCurveTo(cx - s * 0.7, cy - s * 0.1, cx - s * 0.45, cy - s * 0.6); g.quadraticCurveTo(cx, cy - s * 1.1, cx + s * 0.45, cy - s * 0.6);
                    g.quadraticCurveTo(cx + s * 0.7, cy - s * 0.1, cx + s, cy + s * 0.55); g.closePath(); g.fill();
                    g.fillStyle = '#d8336e'; g.beginPath(); g.moveTo(cx - s * 0.55, cy + s * 0.4); g.quadraticCurveTo(cx - s * 0.4, cy - s * 0.5, cx + s * 0.1, cy - s * 0.75);
                    g.quadraticCurveTo(cx + s * 0.5, cy - s * 0.4, cx + s * 0.6, cy + s * 0.4); g.closePath(); g.fill();
                    g.fillStyle = '#ffd21f'; oval(g, cx, cy + s * 0.62, s * 0.3, s * 0.17); g.fill();
                };
                if (BG === 'transparent') {
                    g.strokeStyle = '#f4f2ee'; g.lineWidth = 34; g.lineCap = 'round';
                    g.beginPath(); g.moveTo(40, H * 0.34); g.quadraticCurveTo(W / 2, H * 0.02, W - 40, H * 0.34); g.stroke();
                    bell(W / 2, H * 0.58, W * 0.36);
                    return;
                }
                fill(g, W, H, '#ffffff');
                g.fillStyle = '#ede6f2'; g.fillRect(40, 40, W - 80, H * 0.52); g.strokeStyle = '#1a1a1a'; g.lineWidth = 12; g.strokeRect(40, 40, W - 80, H * 0.52);
                bell(W / 2, H * 0.31, W * 0.32);
                centred(g, 'TACO', W / 2, H * 0.7, SANS(900, 110), '#1a1a1a');
                centred(g, 'BELL', W / 2, H * 0.86, SANS(900, 110), '#1a1a1a');
                return;
            }
            fill(g, W, H, '#5c2a86');
            g.fillStyle = '#e8a3d2'; g.beginPath(); g.arc(58, H / 2 + 2, 28, Math.PI, 0); g.lineTo(88, H / 2 + 22); g.lineTo(28, H / 2 + 22); g.closePath(); g.fill();
            g.fillStyle = '#5c2a86'; g.beginPath(); g.arc(58, H / 2 + 24, 6, 0, 6.3); g.fill();
            centred(g, 'TACO BELL', 290, H / 2 + 2, SANS(900, 56), '#ffffff');
        }
    },
    {   // CVS pharmacy: white plate, red wordmark with the heart
        match: 'cvs',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            centred(g, 'CVS', W / 2 - 70, H / 2 + 2, SANS(900, 66), '#cc0000');
            g.fillStyle = '#cc0000';
            const hx = W / 2 + 22, hy = H / 2 - 2;
            g.beginPath(); g.moveTo(hx, hy + 20); g.bezierCurveTo(hx - 30, hy - 4, hx - 14, hy - 22, hx, hy - 6); g.bezierCurveTo(hx + 14, hy - 22, hx + 30, hy - 4, hx, hy + 20); g.fill();
            centred(g, 'pharmacy', W / 2 + 130, H / 2 + 8, SANS(700, 30), '#cc0000');
        }
    },
    {   // Wendy's: red with the white script and the pigtailed face
        match: 'wendys',
        draw(g, W, H) {
            fill(g, W, H, '#e2203d');
            g.fillStyle = '#f6dcc0'; oval(g, 56, H / 2, 24, 26); g.fill();
            g.fillStyle = '#ffffff'; g.beginPath(); g.arc(40, H / 2 - 12, 10, 0, 6.3); g.arc(72, H / 2 - 12, 10, 0, 6.3); g.fill();
            g.fillStyle = '#e2203d'; g.fillRect(36, H / 2 - 20, 40, 5);
            centred(g, "Wendy's", 290, H / 2 + 2, SCRIPT(62), '#ffffff');
        }
    },
    {   // McDonald's: red band, the golden arches
        match: 'mcdonalds',
        draw(g, W, H) {
            fill(g, W, H, '#d52b1e');
            g.strokeStyle = '#ffc72c'; g.lineWidth = 12; g.lineCap = 'round';
            for (const ox of [-18, 18]) { g.beginPath(); g.moveTo(80 + ox - 22, H - 18); g.lineTo(80 + ox - 22, 30); g.bezierCurveTo(80 + ox - 22, 6, 80 + ox, 6, 80 + ox, 30); g.bezierCurveTo(80 + ox, 6, 80 + ox + 22, 6, 80 + ox + 22, 30); g.lineTo(80 + ox + 22, H - 18); g.stroke(); }
            centred(g, "McDonald's", 330, H / 2 + 2, SANS(800, 54), '#ffc72c');
        }
    },
    {   // Panera Bread: green plate, cream serif wordmark
        match: 'panera',
        draw(g, W, H) {
            fill(g, W, H, '#4c7a34');
            centred(g, 'panera', W / 2 - 50, H / 2 + 2, SERIF(700, 56), '#f4f1e4');
            centred(g, 'BREAD', W / 2 + 140, H / 2 + 8, SANS(800, 26), '#f4f1e4');
        }
    },
    {   // Waffle House: yellow band, black type
        match: 'waffle house',
        draw(g, W, H) {
            fill(g, W, H, '#f6c80f');
            g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, W, 8); g.fillRect(0, H - 8, W, 8);
            const s = fit(g, 'WAFFLE HOUSE', (p) => SANS(900, p), 54, W - 40);
            centred(g, 'WAFFLE HOUSE', W / 2, H / 2 + 2, SANS(900, s), '#1a1a1a');
        }
    },
    {   // Speedway: white with a red and blue swoosh
        match: 'speedway',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            g.fillStyle = '#e31837'; g.beginPath(); g.moveTo(0, H - 12); g.lineTo(W, 12); g.lineTo(W, 30); g.lineTo(0, H); g.fill();
            g.fillStyle = '#0b3d91'; g.beginPath(); g.moveTo(0, H - 30); g.lineTo(W, 0); g.lineTo(W, 10); g.lineTo(0, H - 18); g.fill();
            centred(g, 'SPEEDWAY', W / 2, H / 2 + 6, SANS(900, 50), '#0b3d91');
        }
    },
    {   // Bob Evans: red, white script
        match: 'bob evans',
        draw(g, W, H) {
            fill(g, W, H, '#a31f2d');
            centred(g, 'Bob Evans', W / 2, H / 2 - 6, SCRIPT(54), '#ffffff');
            spaced(g, 'RESTAURANT', W / 2, H - 15, SANS(700, 14), '#f4d8c8', 5);
        }
    },
    {   // Meijer: red, white lettering
        match: 'meijer',
        draw(g, W, H) {
            fill(g, W, H, '#d6001c');
            centred(g, 'Meijer', W / 2 - 60, H / 2 + 2, SANS(900, 58), '#ffffff');
            centred(g, 'EXPRESS', W / 2 + 120, H / 2 + 8, SANS(800, 26), '#ffffff');
        }
    },
    {   // Verizon: white, black wordmark and the red check
        match: 'verizon',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            centred(g, 'verizon', W / 2 - 20, H / 2 + 2, SANS(900, 56), '#111111');
            g.strokeStyle = '#ee0000'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(W / 2 + 126, H / 2 - 16); g.lineTo(W / 2 + 142, H / 2 + 8); g.lineTo(W / 2 + 166, H / 2 - 22); g.stroke();
        }
    },
    {   // Fricker's: orange, white type
        match: 'frickers',
        draw(g, W, H) {
            fill(g, W, H, '#e8731c');
            centred(g, "FRICKER'S", W / 2, H / 2 - 4, SANS(900, 54), '#ffffff');
            spaced(g, 'FAMILY RESTAURANT', W / 2, H - 14, SANS(700, 13), '#ffe9d0', 4);
        }
    },
    {   // El Zarape: serape stripes top and bottom, gold script
        match: 'el zarape',
        draw(g, W, H) {
            const cols = ['#c8201e', '#f2b01e', '#1f8a3c', '#d9d2c0'];
            for (let x = 0; x < W; x += 24) { g.fillStyle = cols[(x / 24) % 4]; g.fillRect(x, 0, 24, 14); g.fillRect(x, H - 14, 24, 14); }
            g.fillStyle = '#2a1d14'; g.fillRect(0, 14, W, H - 28);
            centred(g, 'El Zarape', W / 2, H / 2 + 2, SCRIPT(50), '#f6e0a0');
        }
    },
    {   // Ziggy's: the round black badges in the windows (tall cell), white on charcoal with a red rule on the monument sign
        match: 'ziggys',
        draw(g, W, H) {
            if (H > W) {
                const r = W * 0.46;
                g.fillStyle = '#141416'; g.beginPath(); g.arc(W / 2, H / 2, r, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#f2f2f2'; g.lineWidth = 10; g.beginPath(); g.arc(W / 2, H / 2, r - 22, 0, Math.PI * 2); g.stroke();
                const s = fit(g, "ZIGGY'S", (p) => SERIF(800, p), 110, r * 1.6);
                centred(g, "ZIGGY'S", W / 2, H / 2, SERIF(800, s), '#f2f2f2');
                return;
            }
            fill(g, W, H, '#2a2c30');
            centred(g, "ZIGGY'S", W / 2, H / 2 - 6, SERIF(800, 54), '#f2f2f2');
            g.fillStyle = '#c0392b'; g.fillRect(W / 2 - 120, H - 22, 240, 6);
        }
    },
    {   // Dairy Queen's pole sign (tall cell): blue cabinet, the red DQ oval, white DAIRY QUEEN / COOL CONES HAMBURGERS
        match: 'dairy queen',
        draw(g, W, H) {
            fill(g, W, H, '#1f5fbf');
            g.strokeStyle = '#ffffff'; g.lineWidth = 10; g.strokeRect(16, 16, W - 32, H - 32);
            g.fillStyle = '#ee3124'; oval(g, W / 2, H * 0.17, W * 0.3, H * 0.11); g.fill();
            g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.stroke();
            centred(g, 'DQ', W / 2, H * 0.17 + 4, `italic ${SANS(900, 92)}`, '#ffffff');
            centred(g, 'DAIRY', W / 2, H * 0.42, SANS(900, 116), '#ffffff');
            centred(g, 'QUEEN', W / 2, H * 0.6, SANS(900, 116), '#ffffff');
            centred(g, 'COOL CONES', W / 2, H * 0.76, SANS(800, 54), '#ffffff');
            centred(g, 'HAMBURGERS', W / 2, H * 0.86, SANS(800, 54), '#ffffff');
        }
    },
    {   // Tropical Smoothie Cafe: olive "tropical", small SMOOTHIE, orange CAFE, the DRIVE THRU pill, on the stone panel
        match: 'tropical smoothie',
        draw(g, W, H) {
            fill(g, W, H, '#d9ccb0');
            centred(g, 'tropical', W * 0.3, H * 0.32, SANS(800, 60), '#a19a24');
            centred(g, 'SMOOTHIE', W * 0.38, H * 0.56, SANS(900, 26), '#f0a020');
            centred(g, 'CAFE', W * 0.75, H * 0.38, SANS(900, 76), '#e8532a');
            g.fillStyle = '#3a3d42'; roundRect(g, W * 0.24, H * 0.68, W * 0.52, H * 0.2, H * 0.1); g.fill();
            centred(g, 'DRIVE THRU', W / 2, H * 0.78 + 1, SANS(800, 30), '#ffffff');
        }
    },
    {   // Falcon Health Center: big orange serif FALCON letters over a dark HEALTH CENTER bar
        match: 'falcon health',
        draw(g, W, H) {
            fill(g, W, H, '#8a7564');
            const s = fit(g, 'FALCON', (p) => SERIF(700, p), 120, W - 30);
            centred(g, 'FALCON', W / 2, H * 0.36, SERIF(700, s), '#e2561d');
            g.fillStyle = '#3a3a3e'; g.fillRect(W * 0.1, H * 0.7, W * 0.8, H * 0.22);
            spaced(g, 'HEALTH CENTER', W / 2, H * 0.81 + 1, SERIF(700, 30), '#f2f2f2', 5);
        }
    },
    {   // Quick Stop
        match: 'quick stop',
        draw(g, W, H) {
            fill(g, W, H, '#e8d44a');
            centred(g, 'QUICK STOP', W / 2, H / 2 + 2, SANS(900, 52), '#a31f2d');
        }
    },
    {   // Premier Bank
        match: 'premier bank',
        draw(g, W, H) {
            fill(g, W, H, '#f3f1ea');
            g.fillStyle = '#12365e'; g.fillRect(20, 16, 56, H - 32);
            centred(g, 'P', 48, H / 2 + 2, SERIF(900, 52), '#f3f1ea');
            centred(g, 'Premier Bank', 290, H / 2 + 2, SERIF(700, 46), '#12365e');
        }
    },
    {   // Huntington Bank
        match: 'huntington',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            g.fillStyle = '#7bb83d'; roundRect(g, 22, 16, 52, H - 32, 12); g.fill();
            centred(g, 'H', 48, H / 2 + 2, SANS(900, 46), '#ffffff');
            centred(g, 'Huntington', 290, H / 2 + 2, SANS(700, 46), '#1a5a3c');
        }
    },
    {   // Pizza Pub 516
        match: 'pizza pub',
        draw(g, W, H) {
            fill(g, W, H, '#5a1f24');
            centred(g, 'PIZZA PUB 516', W / 2, H / 2 + 2, SANS(900, 50), '#f6e0a0');
        }
    },
    {   // Subway: white-and-yellow SUB / WAY with the arrows, on the green band
        match: 'subway',
        draw(g, W, H) {
            fill(g, W, H, '#008c15');
            g.font = SANS(900, 58); g.textBaseline = 'middle'; g.textAlign = 'right';
            g.fillStyle = '#ffffff'; g.fillText('SUB', W / 2 + 6, H / 2 + 3);
            g.textAlign = 'left'; g.fillStyle = '#ffc20e'; g.fillText('WAY', W / 2 + 6, H / 2 + 3);
            g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(W / 2 - 150, H / 2 - 22); g.lineTo(W / 2 - 128, H / 2 - 22); g.lineTo(W / 2 - 140, H / 2 - 32); g.fill();
            g.fillStyle = '#ffc20e'; g.beginPath(); g.moveTo(W / 2 + 160, H / 2 + 22); g.lineTo(W / 2 + 182, H / 2 + 12); g.lineTo(W / 2 + 160, H / 2 + 2); g.fill();
        }
    },
    {   // Sweetfish: white type on the stone front, the green poke bowl
        match: 'sweetfish',
        draw(g, W, H) {
            fill(g, W, H, '#6f665a');
            g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(48, H / 2 + 4, 30, 16, 0, 0, Math.PI); g.fill();
            g.fillStyle = '#8bc34a'; g.beginPath(); g.ellipse(48, H / 2 + 2, 26, 7, 0, 0, 6.3); g.fill();
            centred(g, 'Sweetfish', 290, H / 2 - 8, SANS(800, 46), '#ffffff');
            spaced(g, 'BUBBLE TEA & POKE BOWL', 290, H - 16, SANS(700, 13), '#ffffff', 2);
        }
    },
    {   // Underground Printing: black awning, white
        match: 'underground printing',
        draw(g, W, H) {
            fill(g, W, H, '#1c1c20');
            centred(g, 'Underground', W / 2, H / 2 - 10, SCRIPT(40), '#f2f2f2');
            spaced(g, 'PRINTING', W / 2, H - 18, SANS(800, 16), '#f2f2f2', 6);
        }
    },
    {   // Smoketown: chrome caps on stone
        match: 'smoketown',
        draw(g, W, H) {
            fill(g, W, H, '#5a5552');
            spaced(g, 'SMOKETOWN', W / 2, H / 2 + 2, SANS(900, 44), '#e9ecef', 3);
        }
    },
    {   // Snag: the red boxes on the roof, thin white edge, white script
        match: 'snag',
        draw(g, W, H) {
            fill(g, W, H, '#d63a30');
            g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.strokeRect(6, 6, W - 12, H - 12);
            centred(g, 'Snag', W / 2, H / 2 + 2, SCRIPT(64), '#ffffff');
        }
    },
    {   // Campus Pollyeyes: yellow with red-brown lettering
        match: 'pollyeyes',
        draw(g, W, H) {
            fill(g, W, H, '#f2b31e');
            centred(g, 'Campus', W / 2 - 110, H / 2 + 2, SCRIPT(48), '#7a1f17');
            centred(g, 'POLLYEYES', W / 2 + 80, H / 2 + 4, SANS(900, 46), '#7a1f17');
        }
    },
    {   // Grub Guys: brushed-steel capitals
        match: 'grub guys',
        draw(g, W, H) {
            fill(g, W, H, '#20242a');
            g.lineWidth = 3; g.strokeStyle = '#3a3c40';
            g.font = SANS(900, 52); g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeText('GRUB GUYS', W / 2, H / 2 + 2);
            centred(g, 'GRUB GUYS', W / 2, H / 2 + 2, SANS(900, 52), '#c9ccd0');
        }
    },
    {   // Milan Laser Hair Removal: white MILAN over a blue tag line
        match: 'milan',
        draw(g, W, H) {
            fill(g, W, H, '#8a5a42');
            spaced(g, 'MILAN', W / 2, H / 2 - 16, SANS(500, 40), '#ffffff', 6);
            g.fillStyle = '#2f6fd6'; g.fillRect(W / 2 - 170, H / 2 + 8, 340, 30);
            centred(g, 'Laser Hair Removal', W / 2, H / 2 + 24, SANS(700, 24), '#ffffff');
        }
    },
    {   // Jimmy John's: red and black on white
        match: 'jimmy johns',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            g.fillStyle = '#d2232a'; g.fillRect(28, 22, 16, H - 44);
            centred(g, "JIMMY JOHN'S", W / 2 + 20, H / 2 + 2, SANS(900, 50), '#1a1a1a');
        }
    },
    {   // Bric's: the blue oval with white script
        match: 'brics',
        draw(g, W, H) {
            fill(g, W, H, '#d8c9a8');
            g.fillStyle = '#ffffff'; oval(g, W / 2, H / 2, 150, 40); g.fill();
            g.fillStyle = '#2f6fbf'; oval(g, W / 2, H / 2, 142, 33); g.fill();
            centred(g, "Bric's", W / 2, H / 2 - 2, SCRIPT(56), '#ffffff');
        }
    },
    {   // homemade ice cream: white letters outlined blue on the wall
        match: 'homemade ice cream',
        draw(g, W, H) {
            fill(g, W, H, '#d8c9a8');
            const s = fit(g, 'homemade ice cream', (p) => SANS(900, p), 46, W - 20);
            g.font = SANS(900, s); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = '#2f5fae';
            g.strokeText('homemade ice cream', W / 2, H / 2 + 2);
            centred(g, 'homemade ice cream', W / 2, H / 2 + 2, SANS(900, s), '#ffffff');
        }
    },
    {   // First Insurance Group
        match: 'first insurance',
        draw(g, W, H) {
            fill(g, W, H, '#1f2a44');
            centred(g, 'FIRST INSURANCE GROUP', W / 2, H / 2 + 2, SANS(800, 30), '#ffffff');
        }
    },
    {   // Tim Hortons: red, white script
        match: 'tim hortons',
        draw(g, W, H) {
            fill(g, W, H, '#c8102e');
            centred(g, 'Tim Hortons', W / 2, H / 2 + 2, SCRIPT(60), '#ffffff');
        }
    },
    {   // Jersey Mike's: blue with the red stripe
        match: 'jersey mikes',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            g.fillStyle = '#0b3b8c'; roundRect(g, 14, 12, W - 28, H - 24, 18); g.fill();
            g.fillStyle = '#e31837'; g.fillRect(14, H / 2 + 18, W - 28, 6);
            centred(g, "Jersey Mike's", W / 2, H / 2 - 2, SERIF(800, 44, 'italic'), '#ffffff');
        }
    },
    {   // Wingstop: green, white type
        match: 'wingstop',
        draw(g, W, H) {
            fill(g, W, H, '#1d5e38');
            spaced(g, 'WINGSTOP', W / 2, H / 2 + 2, SANS(900, 48), '#ffffff', 4);
        }
    },
    {   // The Oasis: cream plate, grey outlined lettering with the palm
        match: 'oasis',
        draw(g, W, H) {
            fill(g, W, H, '#e8dcc0');
            centred(g, 'The OASIS', W / 2 + 20, H / 2 - 10, SANS(900, 46), '#7a7a80');
            centred(g, 'Restaurant & Delivery', W / 2 + 20, H - 16, SERIF(700, 18, 'italic'), '#3a3a40');
            g.fillStyle = '#5a6a3a'; g.beginPath(); g.ellipse(40, H / 2 - 4, 22, 9, -0.4, 0, 6.3); g.fill(); g.fillRect(38, H / 2, 5, 30);
        }
    },
    {   // College Connection
        match: 'college connection',
        draw(g, W, H) {
            fill(g, W, H, '#ffffff');
            g.fillStyle = '#1f2a44'; roundRect(g, 14, 16, 70, H - 32, 10); g.fill();
            centred(g, 'CC', 49, H / 2 + 2, SANS(900, 34), '#ffffff');
            centred(g, 'COLLEGE', 290, H / 2 - 12, SANS(900, 34), '#1f2a44');
            spaced(g, 'CONNECTION', 290, H / 2 + 20, SANS(700, 20), '#1f2a44', 4);
        }
    },
    {   // Papa John's: red wordmark outlined white, green PIZZA banner over it
        match: 'papa johns',
        draw(g, W, H) {
            fill(g, W, H, '#8a5a42');
            g.fillStyle = '#ffffff'; roundRect(g, 40, 22, W - 80, H - 30, 22); g.fill();
            g.fillStyle = '#c8102e'; roundRect(g, 46, 27, W - 92, H - 40, 18); g.fill();
            centred(g, "PAPA JOHN'S", W / 2, H / 2 + 12, SERIF(900, 42), '#ffffff');
            g.fillStyle = '#0f6b3a'; g.fillRect(W / 2 - 60, 4, 120, 24);
            centred(g, 'PIZZA', W / 2, 17, SANS(900, 18), '#ffffff');
        }
    },
    {   // Pufftopia: white plate with the blue script, blue TOBACCO & VAPE letters under it
        match: 'pufftopia',
        draw(g, W, H) {
            fill(g, W, H, '#8a7158');
            g.fillStyle = '#ffffff'; g.fillRect(W / 2 - 110, 4, 220, 38);
            centred(g, 'PUFFTOPIA', W / 2, 24, SANS(900, 30), '#1f56c8');
            centred(g, 'TOBACCO & VAPE', W / 2, H - 24, SANS(900, 36), '#2f6fe0');
        }
    },
    {   // LeGalley Insurance: a small cream plaque
        match: 'legalley',
        draw(g, W, H) {
            fill(g, W, H, '#f2efe6');
            g.strokeStyle = '#1f2a44'; g.lineWidth = 3; g.strokeRect(8, 8, W - 16, H - 16);
            centred(g, 'LeGalley Insurance', W / 2, H / 2 - 6, SERIF(800, 40), '#1f2a44');
            centred(g, 'Est. 1936', W / 2, H - 18, SERIF(600, 16, 'italic'), '#1f2a44');
        }
    },
    {   // Brathaus / Armed Forces / etc. fall through to generic signs
        match: 'armed forces',
        draw(g, W, H) {
            fill(g, W, H, '#1d3a7a');
            centred(g, 'ARMED FORCES CAREER CENTER', W / 2, H / 2, SANS(800, 28), '#ffffff');
        }
    }
];

/** Draws logo `l`; with `bg` the background becomes that colour (letters on the wall rather than a panel). */
export function drawLogo(l, g, W, H, text, bg = null) {
    BG = bg;
    try { l.draw(g, W, H, text); } finally { BG = null; }
}

/** The drawing for sign text, or null. */
export function logoFor(text) {
    const key = String(text).toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
    for (const l of LOGOS) if (key.includes(l.match)) return l;
    return null;
}
