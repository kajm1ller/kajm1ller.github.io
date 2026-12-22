/**
 * js/game/localConsole.js
 *
 * The in-game console for single player (/ opens it; game.html LOCAL CONSOLE): the admin console's commands
 * (adminConsole.js) run on this game alone. No DOM: game.html hands in what each command does and shows the replies.
 *
 *   const run = createLocalConsole({ weather(kind, k), spawn(what, n), clear(what), status(), log: string[] });
 *   run('weather rain 0.5')   -> the reply text
 */
import { WEATHER_KINDS } from './weather.js';

export const SPAWN_KINDS = ['car', 'plane', 'peds', 'explosion', 'police', 'swat', 'military', 'fbi', 'imogen'];
export const CLEAR_KINDS = ['cars', 'bodies', 'wanted', 'police', 'weather', 'all'];

const HELP = [
    'status                    where you are, the weather, what is loaded',
    'tail [n]                  the last n lines of the game log (default 20)',
    `weather <kind> [0-1]      ${WEATHER_KINDS.join(' | ')} (auto: back to the forecast)`,
    `spawn <what> [n]          ${SPAWN_KINDS.join(' | ')} (n up to 10)`,
    `clear <what>              ${CLEAR_KINDS.join(' | ')}`,
    'cls                       clear this console',
    'Esc or / closes it; Up / Down go through what you typed'
].join('\n');

/** @returns {(line: string) => string} */
export function createLocalConsole(actions) {
    const commands = {
        help: () => HELP,
        status: () => actions.status(),
        tail(args) {
            const n = Math.max(1, Math.min(200, parseInt(args[0], 10) || 20));
            return actions.log.slice(-n).join('\n') || '(log empty)';
        },
        weather(args) {
            const kind = (args[0] || '').toLowerCase();
            if (kind === 'auto') { actions.weather('auto', 1); return 'weather: back to the forecast'; }
            if (!WEATHER_KINDS.includes(kind)) return `weather: ${WEATHER_KINDS.join(' | ')} | auto`;
            const k = args[1] !== undefined && Number.isFinite(Number(args[1])) ? Math.max(0, Math.min(1, Number(args[1]))) : 1;
            actions.weather(kind, k);
            return kind === 'clear' ? 'weather: clear' : `weather: ${kind} ${k}`;
        },
        spawn(args) {
            const what = (args[0] || '').toLowerCase();
            if (!SPAWN_KINDS.includes(what)) return `spawn: ${SPAWN_KINDS.join(' | ')}`;
            const n = /^\d+$/.test(args[1] || '') ? Math.max(1, Math.min(10, parseInt(args[1], 10))) : 1;
            actions.spawn(what, n);
            return `spawned ${n} ${what}`;
        },
        clear(args) {
            const what = (args[0] || '').toLowerCase();
            if (!CLEAR_KINDS.includes(what)) return `clear: ${CLEAR_KINDS.join(' | ')}`;
            if (what === 'weather' || what === 'all') actions.weather('clear', 0);
            if (what !== 'weather') actions.clear(what);
            return `cleared ${what}`;
        }
    };
    return function run(line) {
        const parts = String(line).trim().replace(/^\//, '').split(/\s+/).filter(Boolean);
        if (!parts.length) return '';
        const fn = commands[parts[0].toLowerCase()];
        if (!fn) return `unknown command "${parts[0]}" (help lists them)`;
        try { return fn(parts.slice(1)); } catch (e) { return `error: ${e.message}`; }
    };
}
