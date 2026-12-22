/**
 * js/game/looseFoods.js
 *
 * Food and drink left lying about (looseThings.js puts them on café tables, benches, restaurant tables and kitchen
 * counters, and in people's hands). They're drugs.js DRUGS entries like the drive-thru's (spread into DRUGS there), so
 * picking one up gives you something you hold, eat or drink with a click and drop or throw with Q. Plain, unbranded
 * versions of things: whose they are is the point, not where they came from. `short` is what their owner calls it.
 */
export const LOOSE_FOODS = {
    lf_burger: { name: 'Burger', short: 'burger', method: 'food', shape: 'burger', doses: 4, color: 0xc98a3c, food: true, heal: 14, desc: 'Somebody\'s burger. Still warm.' },
    lf_fries: { name: 'Fries', short: 'fries', method: 'food', shape: 'fries', doses: 5, color: 0xd8352a, food: true, heal: 6, desc: 'A carton of fries.' },
    lf_slice: { name: 'Pizza Slice', short: 'pizza', method: 'food', shape: 'slice', doses: 3, color: 0xe2b04a, food: true, heal: 9, desc: 'A slice of pepperoni.' },
    lf_sandwich: { name: 'Sandwich', short: 'sandwich', method: 'food', shape: 'burrito', doses: 4, color: 0xd9b77a, food: true, heal: 12, desc: 'Turkey and swiss, half wrapped.' },
    lf_chips: { name: 'Bag of Chips', short: 'chips', method: 'food', shape: 'bag', doses: 6, color: 0xf2c230, food: true, heal: 4, desc: 'Salt and vinegar. Half gone.' },
    lf_cookie: { name: 'Cookie', short: 'cookie', method: 'food', shape: 'bar', doses: 2, color: 0x9a6a3a, food: true, heal: 3, desc: 'A big chocolate chip cookie.' },
    lf_coffee: { name: 'Coffee', short: 'coffee', method: 'food', shape: 'drinkcup', doses: 4, color: 0xf2ede4, food: true, heal: 3, desc: 'A paper cup of coffee with a lid.',
        onset: 5, peak: 60, fade: 60, fx: { moveScale: 0.04, label: 'Caffeinated' } },
    lf_iced: { name: 'Iced Latte', short: 'drink', method: 'food', shape: 'drinkcup', doses: 4, color: 0xc9a27a, food: true, heal: 4, desc: 'Mostly ice by now.' },
    lf_redcup: { name: 'Red Cup', short: 'drink', method: 'food', shape: 'drinkcup', doses: 3, color: 0xd32f2f, food: true, heal: 2, desc: 'A red party cup. Something fizzy in it.' }
};
