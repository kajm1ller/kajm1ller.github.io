/**
 * js/game/vlogTalk.js
 *
 * Kaj never stops talking while he vlogs (vlogger.js): between reactions he talks about whatever's around him. These are
 * the pieces: a topic's line ({slots} as in vlogLines.js, plus {place}, {district}, {weather}, {clock}, {item}, {money},
 * {recap}, {plan}, {story}, {chatter}, {comment}, {count}) with sometimes an opener in front and a closer after, so the
 * same few hundred lines come out many thousand ways.
 */

export const OPENERS = [
    'Okay so', 'Alright guys,', 'So yeah,', 'Real talk,', 'Guys,', 'Anyway,', 'Okay chat,', 'Not gonna lie,', 'Honestly,',
    'Okay, okay,', 'Bro,', 'Yo,', 'Listen,', 'Quick update,', 'Low key,', 'So basically,', 'Wait,', 'Okay but', 'Chat,', 'Ngl,'
];
export const CLOSERS = [
    'Crazy.', 'Let me know in the comments.', 'Like and subscribe.', 'Vibes.', 'Love that.', 'Anyway.', 'No cap.', 'For real.',
    'That\'s content.', 'Clip that.', 'Wild.', 'Iconic.', 'We move.', 'You know how it is.', 'Big day.', 'Don\'t tell my mom.',
    'Smash that like button.', 'Hit the bell.', 'Comment below.', 'Respectfully.'
];

export const TALK = {
    street: [
        'we\'re on {street} right now', 'we\'re walking down {street}', 'this is {street}, guys, if you\'re new here',
        'welcome to {street}, home of absolutely nothing', '{street} is looking beautiful today', 'I love {street}, I\'ve been here like a million times',
        'we\'re cruising {street} right now', 'nobody\'s even on {street} right now, it\'s so dead', 'if you live on {street}, comment below, I\'ll wave',
        '{street}, baby, let\'s go', 'shout out to everyone on {street}', 'I think {street} is my favorite street in Bowling Green',
        'they should name {street} after me honestly', 'okay {street}, show us what you got'
    ],
    district: [
        'we\'re in {district} right now', '{district}, the best part of town, don\'t @ me', 'this is {district} guys, it\'s a vibe',
        'welcome to {district}', 'not a lot of people know about {district}, but it\'s honestly so underrated'
    ],
    place: [
        'we\'re at {place} right now', 'okay we just got to {place}', 'shout out {place}, not sponsored', '{place} is so random guys',
        'I come to {place} way too much', 'if you see me at {place}, say hi'
    ],
    walk: [
        'we\'re just walking right now', 'just out here walking, getting my steps in', 'walking vlog, very aesthetic',
        'my legs are so tired guys', 'we\'re on foot today, gas is expensive', 'just a casual walk, nothing to see here',
        'look how fast I walk guys', 'walking and talking, the classic vlog'
    ],
    stand: [
        'we\'re just standing here', 'just chilling right now', 'taking a little break', 'I don\'t even know what I\'m doing right now',
        'just enjoying the moment', 'this is the boring part, sorry guys'
    ],
    drive: [
        'we\'re in the {car} right now', 'this {car} is honestly so nice', 'we\'re driving the {car} today', 'cruising in the {car}',
        'the {car} smells weird guys', 'I love driving the {car}', 'don\'t mind the mess in the {car}', 'this {car} has seen things guys'
    ],
    fast: [
        'we\'re going {mph} miles an hour', '{mph} miles an hour right now', 'we are absolutely flying, {mph}', 'I am not slowing down, {mph}'
    ],
    weather: [
        'the weather is {weather} today', 'it\'s so {weather} out right now', 'honestly the weather\'s {weather}, love that for us',
        'weather update, it\'s {weather}', 'perfect weather for a vlog, {weather}', 'it\'s {weather}, guys, dress accordingly'
    ],
    time: [
        'it\'s {clock} right now', 'it\'s like {clock} guys', 'it\'s {time} and we\'re still going', 'what a beautiful {time}',
        'it\'s {clock}, I should probably be asleep', 'time check, it\'s {clock}'
    ],
    people: [
        'there\'s {who} right over there', 'look at {who}, hi!', '{who} is staring at me guys', 'say hi to {who}, guys',
        'I think {who} recognizes me', '{who} has no idea they\'re in a vlog right now', 'there\'s so many people out here, like {count}',
        '{who} looks like they subscribe', 'should I talk to {who}? Nah'
    ],
    alone: [
        'there\'s literally nobody around', 'it\'s so empty out here', 'where is everyone guys?', 'ghost town vibes right now'
    ],
    holding: [
        'I\'ve got the {item} with me', 'I brought the {item}, obviously', 'the {item} is coming with us', 'look at this {item}',
        'never leave home without the {item}'
    ],
    recap: [
        'so far today we\'ve {recap}', 'quick recap, we\'ve {recap}', 'if you\'re just joining, we\'ve {recap}', 'today we have {recap}, very productive',
        'let\'s recap, we\'ve {recap}'
    ],
    money: [
        'I\'ve got {money} on me right now', 'my bank account says {money}, we\'re rich guys', '{money}, guys, that\'s the budget for today'
    ],
    plan: [
        'next we\'re gonna {plan}', 'I think we should {plan}', 'chat, should we {plan}?', 'later we\'re gonna {plan}, stay tuned',
        'the plan is to {plan}', 'what if we {plan}?'
    ],
    // where you are, business-wise (game.html businessNear: {biz} is the place's name)
    walmart: [
        'we\'re in Walmart right now', 'this Walmart is so big guys, I\'m lost', 'look at all this stuff guys, they have everything',
        'somebody\'s cart just cut me off, Walmart rules', 'I could spend all day in this Walmart, I basically have',
        'they moved everything around again guys, I hate it here', 'Walmart at this hour is a different world',
        'should we buy something? Chat, tell me what to buy', 'the self-checkout is my nemesis guys', 'only two lanes open, classic Walmart',
        'there\'s a guy in pajamas over there, respect', 'Walmart vlog, the people here are unmatched'
    ],
    walmartLot: [
        'we\'re in the Walmart parking lot', 'this Walmart parking lot is huge guys', 'somebody left a cart in a parking spot again, criminal',
        'Walmart parking lot, home of the best people watching', 'I don\'t even remember where I parked'
    ],
    bizFood: [
        'we\'re right by {biz}', '{biz} smells so good right now', 'should we get {biz}? Chat, vote', 'shout out {biz}, not sponsored, but could be',
        'I\'m so hungry and we\'re right next to {biz}, this is a sign'
    ],
    bizGas: [
        'we\'re at {biz}', 'gas prices at {biz} are crazy guys', 'gas station vlog, {biz}, very glamorous', 'I could go for a {biz} hot dog honestly'
    ],
    bizBank: [
        'we\'re right by {biz}', 'should I go in {biz} and check my balance? No, I\'m scared', '{biz}, where my money goes to hide',
        'not robbing {biz}, guys, relax'
    ],
    bizCar: [
        'we\'re by {biz}', '{biz} should sponsor me honestly', 'I need to get my car looked at by {biz}', '{biz}, they know me by name here'
    ],
    bizStore: [
        'we\'re right by {biz}', 'has anyone actually been inside {biz}?', 'shout out {biz}', '{biz} looks open, maybe', 'should we go in {biz}? Comment below'
    ],
    story: ['{story}'],
    chatter: ['{chatter} in the chat says {comment}', 'shout out to {chatter} for the super chat', '{chatter} says {comment}, facts',
        'reading comments, {chatter} says {comment}'],
    filler: [
        'this video is sponsored by nobody', 'don\'t forget to subscribe', 'we\'re trying to hit a million subs this year',
        'my editor is gonna hate this footage', 'I need a new camera honestly', 'thumbnail is gonna go crazy', 'let me know where you\'re watching from',
        'I feel like I\'m being watched', 'my mom watches every video, hi mom', 'we have merch now, link in the bio', 'I\'m not even tired',
        'this is the best vlog ever, I can feel it', 'I really need to drink some water', 'I haven\'t slept in like two days',
        'I think my phone\'s about to die', 'I should do a Q and A soon', 'leave a comment with a video idea', 'I love you guys, genuinely',
        'imagine if this goes viral', 'the algorithm better bless this one', 'I\'m gonna do a face reveal at a million', 'I\'m so hungry right now',
        'this is real life, guys, no scripts', 'I don\'t know where I\'m going with this', 'it\'s been a crazy week honestly',
        'remember to stay hydrated', 'I need to call my mom after this', 'okay I lost my train of thought', 'what was I saying?'
    ]
};

export const PLANS = [
    'go to Walmart', 'get some food', 'go to the bars downtown', 'find a car', 'go fishing', 'go to the auto shop', 'visit Imogen',
    'do a Mukbang', 'go to the gas station', 'call the cops on myself', 'get a Subway sandwich', 'go to the park', 'start a fight',
    'hit up the drive-thru', 'go home and play guitar', 'try to get on the news', 'steal a plane', 'go to campus', 'buy a gun'
];
export const STORIES = [
    'one time I fell asleep in a Walmart, true story', 'my uncle used to live around here, he\'s in jail now',
    'I once ate twelve burritos in one sitting, I don\'t recommend it', 'I almost got a job at McDonald\'s once',
    'somebody stole my bike on this exact street', 'I used to skateboard here when I was a kid, I was terrible',
    'the first time I drove a car I hit a mailbox', 'I got kicked out of a bar downtown last week, long story',
    'I saw a guy fight a goose here one time', 'my ex lives around here somewhere, don\'t tell her',
    'I failed my driving test three times', 'I met a guy named Gerald here once, legend', 'I once got lost in the BGSU library for six hours',
    'I got food poisoning from a gas station sushi, never again'
];
export const CHATTERS = ['xXGamerXx', 'Brayden', 'Kayleigh', 'BigMike', 'DankLord69', 'Jessica', 'Tyler', 'Gerald', 'TacoKing', 'Ashley',
    'Dylan', 'xXNoScopeXx', 'Grandma Linda', 'Hunter', 'Mason'];
export const COMMENTS = ['first', 'you\'re crazy', 'do a flip', 'this is the best channel', 'shout me out', 'go to Walmart', 'you\'re gonna get arrested',
    'I love you Kaj', 'where\'s Imogen', 'more drugs', 'hit the griddy', 'rate my setup', 'is this real', 'what car is that', 'lol'];
