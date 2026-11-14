/**
 * Lists every song under media/loadingmusic (sub-folders too) into media/loadingmusic/songs.json, which the loading
 * screen picks its music from (game.html, along with its own few in media/). Re-run after adding songs:
 *   node tools/buildLoadingSongs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'media/loadingmusic', AUDIO = /\.(mp3|m4a|ogg|wav)$/i;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : AUDIO.test(e.name) ? [path.join(d, e.name)] : []);
const songs = walk(DIR).map((f) => path.relative(DIR, f).split(path.sep).join('/')).sort();
fs.writeFileSync(path.join(DIR, 'songs.json'), JSON.stringify(songs, null, 1));
console.log(songs.length, 'songs');
