import test from 'node:test';
import assert from 'node:assert/strict';
import { usRoadWidth, widenOsmText } from '../../tools/usRoadWidths.mjs';

test('US widths: two lanes and parking on a street, lanes and shoulders on highways, nothing for paths', () => {
    assert.equal(usRoadWidth({ highway: 'residential' }), 9.0);
    assert.equal(usRoadWidth({ highway: 'motorway', lanes: '3' }), 15);
    assert.equal(usRoadWidth({ highway: 'primary', lanes: '4' }), 16.8);
    assert.equal(usRoadWidth({ highway: 'service', service: 'driveway' }), 3.6);
    assert.equal(usRoadWidth({ highway: 'footway' }), null);
    assert.equal(usRoadWidth({ highway: 'pedestrian', area: 'yes' }), null);
});

test('widenOsmText adds a width to untagged roads, keeps a mapper\'s, and replaces its own on a re-run', () => {
    const osm = [
        '<osm>',
        '  <way id="1">', '    <nd ref="1"/>', '    <tag k="highway" v="residential"/>', '  </way>',
        '  <way id="2">', '    <nd ref="1"/>', '    <tag k="highway" v="primary"/>', '    <tag k="width" v="12"/>', '  </way>',
        '  <way id="3">', '    <nd ref="1"/>', '    <tag k="highway" v="footway"/>', '  </way>',
        '</osm>'].join('\n');
    const a = widenOsmText(osm);
    assert.equal(a.set, 1);
    assert.match(a.text, /<way id="1">[\s\S]*?<tag k="width" v="9"\/>[\s\S]*?<\/way>/);
    assert.equal((a.text.match(/k="width"/g) || []).length, 2);
    const b = widenOsmText(a.text);
    assert.equal(b.text, a.text, 'idempotent');
    // a way changed upstream (now oneway): its width follows
    const c = widenOsmText(a.text.replace('<tag k="highway" v="residential"/>', '<tag k="highway" v="residential"/>\n    <tag k="oneway" v="yes"/>'));
    assert.match(c.text, /<tag k="width" v="6"\/>/);
});
