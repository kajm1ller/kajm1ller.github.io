/**
 * What Walmart's people say (walmart.js picks from these; each list is dealt like a deck so a line doesn't come back
 * before the rest have). Every worker hates being there, and makes sure you know it.
 * `{dept}` / `{aisle}` / `{item}` / `{total}` / `{hours}` are filled in.
 */
export const WORKER_LINES = {
    // a worker near you, now and then, unprompted
    idle: [
        'Eight more hours. Eight.',
        'I used to have dreams, you know.',
        'If one more person asks me where the bathroom is...',
        'They told me this was temporary. That was four years ago.',
        'My feet hurt in ways I didn\'t know feet could hurt.',
        'Corporate says we have to smile. I\'m smiling. This is it.',
        'I\'m not even supposed to be in this department today.',
        'Do you know what I make an hour? Don\'t ask. It\'s depressing.',
        'Somebody left a raw chicken in the toy aisle again.',
        'I\'m on hour {hours} of an eight-hour shift. Do the math.',
        'This vest is the only thing holding me together.',
        'They cut my hours and doubled my work. Love that for me.',
        'I swear the music in here plays the same twelve songs.',
        'Every day I come in, and every day it\'s Walmart again.',
        'I\'m saving up to quit. I\'ve saved eleven dollars.',
        'The self-checkouts are going to replace me. Honestly? Let them.',
        'I\'ve walked nine miles today. Inside this building.',
        'If you need help, there\'s a button. Don\'t press it.',
        'My manager said I have "potential." To work more.',
        'Somewhere out there, people have weekends.',
        'I counted the ceiling tiles on my break. There aren\'t any. It\'s a warehouse.',
        'I dream about this place. In the dreams I also work here.',
        'Clean-up on every aisle. Forever.',
        'Twenty minute lunch. Seventeen of them walking to the break room.',
        'Don\'t look at me like that. I didn\'t choose this. Rent chose this.',
        'Rollback? I\'d like to roll back my whole life.',
        'If I see one more cart left in a parking space...',
        'You ever just stand in the freezer aisle to feel something?',
    ],
    // you said hello / pressed E at them
    talk: [
        'Can I help you? Please say no.',
        'Hi, welcome to Walmart, what do you want.',
        'I\'m on break. Well, I\'m not. But spiritually I am.',
        'Whatever it is, it\'s probably in aisle {aisle}. Or it\'s not. I don\'t know.',
        'Looking for {dept}? It\'s over there somewhere. Good luck.',
        'If it\'s not on the shelf, we don\'t have it. I\'m not going in the back.',
        'You want me to check in the back? There is no back. The back is a lie.',
        'Oh good. A customer. My favourite.',
        'I\'d love to help but I just don\'t have it in me today.',
        'Don\'t ask me about prices. The scanner knows. I don\'t.',
        'Do you need something or are you just here like the rest of us?',
        'I have been asked that four hundred times today. The answer is still no.',
        'Sure, I can help. Give me a minute to remember why I\'m alive.',
        'Hey. Yeah. I work here. Unfortunately.',
        'Price check? I\'ll just say a number. Seven dollars.',
        'Corporate says I have to ask if you found everything okay. Did you? I don\'t care.',
    ],
    // the greeters at the doors
    greet: [
        'Welcome to Walmart. Sorry.',
        'Go fuck yourself.',
        'Hi. Welcome. Get a cart. Or don\'t. I\'m not your mom.',
        'Welcome to Walmart, where dreams come to die.',
        'Hello. I\'m paid to say hello. Hello.',
        'Welcome in. The exit\'s right there if you change your mind.',
        'Hi there. Have a great day.',
        'I\'m going to kill myself after this shift.'
    ],
    bye: [
        'Thanks for shopping. Don\'t come back. I mean, do. I have to say that.',
        'Have a nice day. I won\'t.',
        'Bye. Take me with you.',
        'Receipt? No? Good. I don\'t want to check it either.',
    ],
    // ringing you up
    cashier: [
        'Your total is {total}. Do you want a bag? It\'s ten cents. It\'s always ten cents.',
        'That\'ll be {total}. Card goes in the chip thing. No, the other way.',
        '{total}. Would you like to round up for charity? I would like to round up my pay.',
        'Did you find everything okay? Don\'t answer that. {total}.',
        '{total}. Have a Walmart day. Whatever that means.',
        'Beep. Beep. Beep. That\'s my whole job. {total}.',
        'You\'ve got {item} in there. Bold choice. {total}.',
    ],
    declined: [
        'Card declined. Join the club.',
        'It says declined. That\'s embarassing.',
        'Declined. All that Doordash adds up, huh?',
    ],
    // self-checkout
    kiosk: [
        'Unexpected item in the bagging area.',
        'Please place the item in the bag.',
        'Assistance is on the way. (It is not.)',
        'Thank you for shopping at Walmart. Total: {total}.',
    ],
    // you walked out with stuff you didn't pay for
    stolen: [
        'Hey! You didn\'t pay for that! ...Eh. Not my problem.',
        'Ma\'am— sir— whatever. I\'m not chasing you. I make fourteen dollars.',
        'The alarm\'s going off. I\'m going to pretend it isn\'t.',
        'I saw that. I\'m telling no one. I hate it here too.',
        'Solidarity!'
    ],
    // stocking shelves
    stock: [
        'You take one, I put one back. Forever. This is my life.',
        'Who keeps buying all the {item}?',
        'Please stop taking things off the shelf I just fixed.',
        'I just zoned this. Seriously.',
    ],
    // in the middle of a fight, a shot, a head popping
    panic: [
        'NOPE. I\'m done. I\'m clocking out!',
        'This is NOT in my job description!',
        'I knew I should have called in today!',
        'Not for fourteen dollars an hour!',
    ],
};

export const SHOPPER_LINES = [
    'Where do they keep the batteries now?',
    'Why is everything in a different place every time.',
    'Honey, do we need milk? ...Hello?',
    'Rollback? On this? Yeah right.',
    'I only came in for one thing.',
    'Who leaves a cart in the middle of the aisle?',
    'Is this the line for the pharmacy or the checkout?',
    'They moved the cereal again.',
    'Twelve dollars for this? Unbelievable.',
    'Have you seen my kid? He was just here.',
    'Self-checkout\'s broken again.',
    'Ooh, a sale.',
    'I spent two hundred dollars and I don\'t know how.',
    'Excuse me. Excuse me. Do you work here? Oh. Sorry.',
];

/** A shuffled deck over a list: next() deals each line once before any comes back. */
export class LineDeck {
    constructor(list, seed = 1) { this.list = list; this.order = []; this.seed = seed; }
    next(fill = {}) {
        if (!this.order.length) {
            this.order = this.list.map((_, i) => i);
            for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.order[i], this.order[j]] = [this.order[j], this.order[i]]; }
        }
        let s = this.list[this.order.pop()];
        for (const [k, v] of Object.entries(fill)) s = s.split(`{${k}}`).join(v);
        return s;
    }
}
