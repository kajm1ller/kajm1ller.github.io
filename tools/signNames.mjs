/** US street sign abbreviations ("East Wooster Street" -> "E Wooster St"), shared by the sign bakes. */
const DIRS = { North: 'N', South: 'S', East: 'E', West: 'W', Northeast: 'NE', Northwest: 'NW', Southeast: 'SE', Southwest: 'SW' };
const SUFFIX = {
    Street: 'St', Avenue: 'Ave', Road: 'Rd', Drive: 'Dr', Boulevard: 'Blvd', Lane: 'Ln', Court: 'Ct',
    Place: 'Pl', Circle: 'Cir', Highway: 'Hwy', Parkway: 'Pkwy', Terrace: 'Ter', Trail: 'Trl',
    Square: 'Sq', Way: 'Way', Pike: 'Pike', Point: 'Pt', Crossing: 'Xing', Expressway: 'Expy'
};
const ROUTE = [[/^County (Road|Highway|Rd|Hwy) /i, 'CR '], [/^Township (Road|Highway|Rd|Hwy) /i, 'TR '], [/^State (Route|Road|Highway) /i, 'SR ']];
export function signName(name) {
    // Ohio's numbered roads: "County Highway 623" -> "CR 623", "Township Road 313" -> "TR 313"
    for (const [re, to] of ROUTE) if (re.test(name.trim())) return name.trim().replace(re, to);
    const words = name.trim().split(/\s+/);
    // "East Wooster Street" -> "E Wooster St", but "South Street" stays "South St"
    if (words.length > 2 && DIRS[words[0]]) words[0] = DIRS[words[0]];
    const last = words.length - 1;
    if (last > 0 && SUFFIX[words[last]]) words[last] = SUFFIX[words[last]];
    // "Bowling Green Road East" -> "Bowling Green Rd E"
    if (last > 1 && DIRS[words[last]] && SUFFIX[words[last - 1]]) {
        words[last - 1] = SUFFIX[words[last - 1]];
        words[last] = DIRS[words[last]];
    }
    return words.join(' ');
}

