/**
 * js/game/npcNotices.js
 *
 * The everyday things people notice you doing, and who they are decides how they take it: a burnout gets a cheer from
 * partiers and a shaken fist from an older person. npcLife.js `notice(id)` picks who's nearest.
 *
 * NOTICES[id] = { range, gap (s before this one comes up again), who (people who react; the nearest speaks), lines, emote }
 * `lines` and `emote` are keyed by ped.style (student, partier, adult, older, worker, shopper, athlete, cop) with `any` as the
 * fallback. `film`: some get a phone out. No DOM, no three.js. Test: test/unit/npcLife.test.js.
 */
export const NOTICES = Object.freeze({
    // ---- Showing off in a car
    stunt: {
        range: 30, gap: 6, who: 5,
        lines: {
            any: ['Whoa! Easy, buddy!', 'Who drives like that?', 'Somebody\'s compensating.', 'That is a lot of tire to waste.'],
            partier: ['Yeah! Do it again!', 'Hell yeah, send it!', 'Oh my god, that was sick!', 'Burn it!', 'Bro! Bro! Bro!', 'Whooo! Look at that thing go!'],
            student: ['Yo, that was sick!', 'Do a donut!', 'Did anyone get that on video?', 'That\'s coming out of your tuition.'],
            older: ['Slow down, you maniac!', 'Kids these days!', 'I know your mother!', 'There are children on this street!', 'I\'m writing down your plate!'],
            cop: ['Really? Right in front of me?']
        },
        emote: { any: 'shake', partier: 'cheer', student: 'cheer', older: 'fist', worker: 'nod', cop: 'facepalm' },
        film: true
    },
    horn: {
        range: 14, gap: 5, who: 3,
        lines: {
            any: ['Jesus! I heard you!', 'Yeah, yeah, I see you.', 'Do you know me?', 'What? What did I do?', 'That is one sad horn.'],
            partier: ['Ayyyy! Honk honk!', 'Woo! Honk if you love Bowling Green!', 'Do it again!'],
            older: ['No need for that!', 'I\'m not deaf, you know!', 'I have a heart condition!'],
            cop: ['You want to try that again?']
        },
        emote: { any: 'handsHead', partier: 'cheer', older: 'fist', student: 'wave' }
    },
    radio: {
        range: 11, gap: 22, who: 4,
        lines: {
            any: ['Oh, I love this song.', 'Nice tunes.', 'Is that playing or is your car dying?'],
            partier: ['Turn it up!', 'This is my song!', 'Hey! Take us with you!'],
            student: ['Okay, I respect it.', 'Add me on Spotify.'],
            older: ['Turn that racket down!', 'That\'s not music!', 'In my day you could hear the words.']
        },
        emote: { any: 'bob', older: 'shake', worker: 'nod' }
    },
    kerbCrawl: {
        range: 7, gap: 25, who: 1,
        lines: { any: ['Can I help you?', 'Why are you driving so slow?', 'I am not getting in that van.', 'Are you lost or just creepy?', 'I have my location on, just so you know.', 'I can see your plate.'] },
        emote: { any: 'crossArms' }
    },
    reversing: {
        range: 16, gap: 18, who: 2,
        lines: { any: ['You know that thing goes forward too, right?', 'Other way, buddy.', 'Is this a bit?'], older: ['Good lord.'], partier: ['Moonwalk it!'] },
        emote: { any: 'point', partier: 'cheer' }
    },
    carJump: {
        range: 34, gap: 8, who: 3,
        lines: { any: ['Did that car just fly?', 'That\'s not how speed bumps work.', 'Your alignment is gone, man.'], partier: ['AIR TIME!', 'Ten out of ten!'], older: ['Lord have mercy.'] },
        emote: { any: 'handsHead', partier: 'cheer' },
        film: true
    },
    wreckedCar: {
        range: 12, gap: 40, who: 1,
        lines: { any: ['Dude, your bumper\'s hanging off.', 'That car have insurance?', 'You know that\'s smoking, right?', 'Rough day?', 'Lemme guess. The other guy\'s fault.'], older: ['That thing shouldn\'t be on the road.'] },
        emote: { any: 'point' }
    },
    carFire: {
        range: 18, gap: 14, who: 2,
        lines: { any: ['Uh, buddy? Your car\'s on fire.', 'Is that supposed to be doing that?', 'Dude! Fire! Fire on your car!', 'That\'s not a great sign.'], partier: ['Sick flames!'] },
        emote: { any: 'point', partier: 'cheer' },
        film: true
    },
    carInWater: {
        range: 40, gap: 12, who: 4,
        lines: { any: ['There is a car in the pond.', 'Did they just drive into the pond?', 'That\'s not a boat, man!', 'Hey! You okay in there?'], partier: ['Submarine!'] },
        emote: { any: 'handsHead', partier: 'cheer' },
        film: true
    },
    crashParked: {
        range: 34, gap: 5, who: 4,
        lines: { any: ['Oooooh.', 'Somebody\'s insurance is going up.', 'That wasn\'t even moving!', 'It was parked, man! It was parked!', 'Please be a note. Leave a note.', 'I saw nothing.'], partier: ['Ohhhh! Do it again!'] },
        emote: { any: 'handsHead', partier: 'cheer', student: 'laugh' },
        film: true
    },
    planeLow: {
        range: 90, gap: 14, who: 5,
        lines: { any: ['Is that plane supposed to be that low?!', 'Duck! Duck!', 'Pull up! Pull up!', 'Is that thing landing here?!'], partier: ['Yeaaah! Buzz the tower!'] },
        emote: { any: 'duck', partier: 'cheer' },
        film: true
    },
    carjackSeen: {
        range: 25, gap: 10, who: 2,
        lines: { any: ['Hey! That\'s not your car!', 'Did you just steal that?', 'Is that your car?', 'Somebody call someone!'], older: ['I\'m telling your mother!'] },
        emote: { any: 'point' }
    },
    bailCar: {
        range: 30, gap: 6, who: 4,
        lines: { any: ['Did they just jump out of that car?!', 'The car is still going!', 'Who\'s driving?! WHO IS DRIVING?!', 'That\'s one way to park.'], partier: ['Stunt man!'] },
        emote: { any: 'handsHead', partier: 'cheer' },
        film: true
    },
    // ---- On foot
    fall: {
        range: 16, gap: 5, who: 3,
        lines: { any: ['Ooh! You okay?', 'That looked like it hurt.', 'Did you mean to do that?', 'You good? You good?', 'Stick the landing next time.'], partier: ['Ohhhh! Six out of ten!'], student: ['Are you filming? Tell me you\'re filming.'], older: ['Don\'t move, you might have broken something!'] },
        emote: { any: 'handsHead', partier: 'laugh', student: 'laugh' }
    },
    sprint: {
        range: 8, gap: 16, who: 2,
        lines: { any: ['Where\'s the fire?', 'Who\'s chasing you?', 'Should I be running too?', 'Excuse you!', 'Whoa, slow down.'], athlete: ['Nice pace!', 'On your left next time!'], older: ['No running!'] },
        emote: { any: 'lookBack', athlete: 'nod' }
    },
    drunk: {
        range: 11, gap: 22, who: 2,
        lines: { any: ['Somebody had a good night.', 'You okay, buddy?', 'Maybe drink some water.', 'Careful, there\'s a curb.', 'Are you walking or falling slowly?'], partier: ['My guy! Same!', 'One more?', 'You\'re doing great, sweetie.'], older: ['At this hour?', 'Disgraceful.'], cop: ['Have you been drinking tonight?'] },
        emote: { any: 'shake', partier: 'cheer' }
    },
    vomit: {
        range: 16, gap: 8, who: 4,
        lines: { any: ['Oh, that\'s disgusting.', 'Ew! Ew ew ew!', 'Dude! My shoes!', 'I\'m gonna be sick too.', 'Get it all out, buddy.'], partier: ['Chug! Chug! Chug! Oh wait.', 'Rookie.', 'Hold your own hair!'], older: ['Good heavens.'] },
        emote: { any: 'coverMouth', partier: 'laugh' },
        film: true
    },
    drinking: {
        range: 9, gap: 25, who: 1,
        lines: { any: ['Bit early for that, isn\'t it?', 'You know that\'s illegal out here, right?', 'Got another one of those?'], partier: ['Cheers!', 'Shotgun it!'], older: ['In public!'] },
        emote: { any: 'shake', partier: 'cheer' }
    },
    smoking: {
        range: 9, gap: 25, who: 1,
        lines: { any: ['Is that what I think it is?', 'Smells like Colorado.', 'Hey, you got another one?', 'Not near my kid, man.', 'Whatever you\'re on, I want some.'], partier: ['Puff puff pass, bro!'], older: ['Those things will kill you.'], cop: ['I\'m going to pretend I didn\'t see that.'] },
        emote: { any: 'coverMouth', partier: 'wave' }
    },
    hardDrugs: {
        range: 9, gap: 25, who: 2,
        lines: { any: ['Oh my god. Are you doing that right here?', 'Wow. Okay.', 'Dude, there are people around.', 'I\'m going to walk this way now.', 'Whoa. Hey. That\'s a lot.'], older: ['Your poor mother.'], cop: ['You have got to be kidding me.'] },
        emote: { any: 'handsHead', older: 'shake' }
    },
    eating: {
        range: 7, gap: 28, who: 1,
        lines: { any: ['Ooh, where\'d you get that?', 'You gonna finish that?', 'That smells amazing.', 'Is that frozen?', 'You know you\'re supposed to cook that.'] },
        emote: { any: 'point' }
    },
    balloon: {
        range: 9, gap: 25, who: 2,
        lines: { any: ['Is that a balloon?', 'Happy birthday, I guess.', 'Dude, is that whippets?', 'Whose party is this?'], partier: ['Let me hit that!'] },
        emote: { any: 'shrug', partier: 'cheer' }
    },
    bleeding: {
        range: 9, gap: 26, who: 1,
        lines: { any: ['Dude, you\'re bleeding.', 'You should really see someone about that.', 'Do you need an ambulance?', 'Is that your blood?', 'Buddy, you\'re leaking.'], older: ['Let me get a towel.'] },
        emote: { any: 'coverMouth' }
    },
    shovel: {
        range: 9, gap: 24, who: 2,
        lines: { any: ['What\'s the shovel for?', 'Uh, who are you burying?', 'It hasn\'t snowed in months.', 'Please tell me that\'s for gardening.', 'I didn\'t see anything.'], older: ['That\'s my shovel!'], worker: ['Union rules, man. You can\'t just dig.'] },
        emote: { any: 'handsUp', worker: 'shake' }
    },
    fishing: {
        range: 12, gap: 30, who: 1,
        lines: { any: ['Catching anything?', 'You know that\'s a retention pond, right?', 'Are they biting?', 'I wouldn\'t eat anything out of there.', 'You got a license for that?'], older: ['Used to be good fishing here, back in \'72.'] },
        emote: { any: 'nod' }
    },
    fishCaught: {
        range: 18, gap: 12, who: 3,
        lines: { any: ['Nice one!', 'Whoa, look at that!', 'That\'s a keeper!', 'Are you going to eat that?', 'Ha! Now I\'ve seen everything.'], older: ['I caught one twice that size in \'72.'] },
        emote: { any: 'clap', older: 'nod' }
    },
    guitar: {
        range: 11, gap: 26, who: 2,
        lines: { any: ['Play Freebird!', 'You know any Neil Young?', 'Do you take requests?', 'Please don\'t play Wonderwall.'], partier: ['WONDERWALL! WONDERWALL!'] },
        emote: { any: 'clap' }
    },
    lockpicks: {
        range: 7, gap: 26, who: 1,
        lines: { any: ['Are those lockpicks?', 'Lost your keys?', 'Is that your house?', 'I\'m going to go ahead and not ask.'], cop: ['Mind telling me what those are for?'] },
        emote: { any: 'shrug' }
    },
    picking: {
        range: 14, gap: 16, who: 1,
        lines: { any: ['Hey, is that your door?', 'You live here?', 'That\'s not how keys work.', 'Do you need help, or should I call someone?'], older: ['I\'m calling the Hendersons!'] },
        emote: { any: 'point' }
    },
    swim: {
        range: 24, gap: 18, who: 2,
        lines: { any: ['You know that\'s runoff, right?', 'Are you swimming in that?', 'People pee in there. Geese pee in there.', 'You\'re going to get something.', 'Are they okay? Should we help?'], partier: ['Is it warm?! I\'m coming in!', 'Cannonball!'], older: ['No swimming! There\'s a sign!'] },
        emote: { any: 'point', partier: 'cheer', older: 'fist' }
    },
    whiff: {
        range: 11, gap: 14, who: 2,
        lines: { any: ['Who are you fighting?', 'You okay?', 'I think you got him, man.', 'The air had it coming.', 'Is this like a tai chi thing?'], partier: ['Get him, champ!'], older: ['Somebody call their family.'] },
        emote: { any: 'shrug', partier: 'laugh' }
    },
    punchCar: {
        range: 16, gap: 8, who: 2,
        lines: { any: ['What did that car ever do to you?', 'Dude! You\'re going to break your hand!', 'Is that your car?', 'I think it\'s winning.', 'Hey! That\'s my car!'], partier: ['Finish him!'] },
        emote: { any: 'handsHead', partier: 'cheer' }
    },
    dropCash: {
        range: 9, gap: 6, who: 1,
        lines: { any: ['Hey, you dropped something!', 'Is that a twenty?', 'Are you just throwing money?', 'I\'ll take that off your hands.'], partier: ['Make it rain!'] },
        emote: { any: 'point', partier: 'cheer' }
    },
    littering: {
        range: 9, gap: 10, who: 1,
        lines: { any: ['Hey! Pick that up!', 'You dropped your... whatever that is.', 'There\'s a trash can right there.'], older: ['Litterbug!', 'This is a nice neighborhood!'] },
        emote: { any: 'point', older: 'fist' }
    },
    wanted: {
        range: 12, gap: 24, who: 2,
        lines: { any: ['Aren\'t you the one from the news?', 'They\'re looking for you, you know.', 'Those sirens for you?', 'I didn\'t see you. Keep walking.'], partier: ['Run, man! Run!'], older: ['I\'ve got you on my Ring camera.'] },
        emote: { any: 'lookBack', partier: 'fist' }
    },
    busted: {
        range: 26, gap: 10, who: 4,
        lines: { any: ['Ha! They got you.', 'Knew it.', 'What\'d you do?', 'Serves you right!'], partier: ['Free my guy!', 'F the police!'], older: ['About time.'] },
        emote: { any: 'point', partier: 'fist', older: 'nod' },
        film: true
    },
    // ---- Being looked at, followed, walked up to
    staring: {
        range: 7, gap: 6, who: 1,
        lines: { any: ['Can I help you?', 'Take a picture, it\'ll last longer.', 'Do I know you?', 'Is there something on my face?', 'You need something, pal?'], partier: ['Whatcha looking at?'], older: ['Haven\'t you got somewhere to be?'] },
        emote: { any: 'shrug' }
    },
    stillStaring: {
        range: 7, gap: 6, who: 1,
        lines: { any: ['Okay, this is getting weird.', 'Alright, I\'m going to go now.', 'You haven\'t blinked once.', 'Nope. Bye.'] },
        emote: { any: 'handsUp' }
    },
    // A phone kept on them (npcLife.js _filmed): asked, then angry, then they've had enough
    filmed: {
        range: 8, gap: 4, who: 1,
        lines: { any: ['Are you filming me?', 'Uh, is that a camera?', 'Hey, I didn\'t say you could film me.', 'Are you recording right now?', 'Can you not?', 'Am I in your video or something?'], older: ['Young man, are you taking my picture?'], partier: ['Ayy, am I gonna be famous? ...No? Then quit it.'] },
        emote: { any: 'coverMouth' }
    },
    filmedAngry: {
        range: 9, gap: 4, who: 1,
        lines: { any: ['Get that camera out of my face!', 'Dude, stop filming me!', 'I said stop recording!', 'Put the phone down, man.', 'I don\'t consent to this! Turn it off!', 'Back up with the phone. Now.', 'You don\'t have my permission to post that!'], older: ['I\'ll call the police, I swear!'], worker: ['I\'m on the clock, get that out of my face!'] },
        emote: { any: 'point' }
    },
    filmedFed: {
        range: 9, gap: 4, who: 1,
        lines: { any: ['That\'s it! Gimme that phone!', 'You wanna film something? Film this!', 'Okay, you asked for it.', 'I\'m about to smack that phone out your hand.', 'Unbelievable. Content creators, man.', 'You\'re not putting me on the internet!'], older: ['Disgraceful. Absolutely disgraceful.'] },
        emote: { any: 'fist' }
    },
    followed: {
        range: 6, gap: 12, who: 1,
        lines: { any: ['Are you following me?', 'Why are you following me?', 'Dude. Back up.', 'I will scream, I swear.', 'My friends know where I am.'], older: ['I have pepper spray!'] },
        emote: { any: 'lookBack' }
    },
    dogFriendly: {
        range: 4, gap: 30, who: 1,
        lines: { any: ['Don\'t worry, he\'s friendly.', 'He doesn\'t bite. Much.', 'You can pet him if you want.', 'Sorry, he does this with everyone.', 'He likes you!'] },
        emote: { any: 'nod' }
    },
    onYourLeft: {
        range: 5, gap: 12, who: 1,
        lines: { any: ['On your left!', 'Coming through!', 'Morning!', 'Passing!'] },
        emote: { any: 'wave' }
    },
    drunkFriend: {
        range: 4, gap: 20, who: 1,
        lines: { any: ['You\'re my best friend. Who are you?', 'I love you, man. I really do.', 'Hey. Hey. Hey. Listen. Listen. No, listen.', 'Do you know where I live?', 'You got a really nice head.'] },
        emote: { any: 'wave' }
    },
    asks: {
        range: 5, gap: 34, who: 1,
        lines: {
            any: ['Got a light?', 'Hey, you know what time it is?', 'Do you know if the Kroger\'s still open?', 'Could you take our picture? No? Okay.', 'Do you have a dollar? For the bus?', 'Sorry, is this Wooster?'],
            student: ['Do you know where Olscamp is?', 'Hey, you got a charger on you?', 'Is the Union still open?'],
            older: ['Excuse me, could you read this for me? I don\'t have my glasses.', 'Do you know how to work these phones?'],
            partier: ['Which way to Howard\'s?', 'Is Uptown still good?', 'Do you have a Juul or anything?']
        },
        emote: { any: 'point' }
    }
});

/** Walking right through what someone's doing: scene key (a TROUPES key or a scene type) -> what they say. */
export const WALK_THROUGH = Object.freeze({
    frisbee: ['Heads up!', 'Hey, we\'re playing here!', 'Dude, you\'re in the way.'],
    football: ['Heads up!', 'Go long! No, not you.', 'You want in, or what?'],
    soccer: ['Hey! Pass it back!', 'You\'re standing on the field, man.', 'Sub in or get out!'],
    hacky: ['Hey, you\'re breaking the circle.', 'Want in? It\'s harder than it looks.'],
    cornhole: ['Whoa, whoa, that\'s my throw!', 'You\'re standing in the lane.', 'That\'s a penalty, buddy.'],
    horseshoes: ['Careful, these things are heavy!', 'You trying to get brained?'],
    hoop: ['Check it!', 'You got next?', 'Hey, you\'re in the paint.'],
    yoga: ['Could you... could you not?', 'Namaste. Over there.', 'We\'re trying to find our center.'],
    taichi: ['Please. We are breathing.', 'Please, you\'re in my energy.'],
    guitarCircle: ['Hey man, you play?', 'Pull up some grass.'],
    garden: ['Watch the tomatoes!', 'Those are my begonias!'],
    hose: ['Careful, I\'ll get you wet.', 'Hey! Off the lawn!'],
    grill: ['Hungry? Too bad, these are spoken for.', 'You from the neighborhood?', 'You want a burger, or you just looking?'],
    bonfire: ['Pull up a seat!', 'Bring anything to burn?'],
    stargaze: ['Dude, you\'re blocking Orion.', 'Shh. Look up.'],
    busker: ['Tips are in the case, friend.', 'Hey, you\'re standing in my spotlight.'],
    preacher: ['You! Yes, you! I see you!', 'It\'s not too late for you, my child!'],
    flyers: ['Got a minute? Everyone\'s got a minute.', 'Here, take one. Please. I have so many.'],
    protest: ['Join us, brother!', 'Are you with us or against us?'],
    bell: ['Spare a dollar?', 'God bless. Or a quarter?'],
    signSpin: ['Careful! This thing has a range.', 'Mattresses, my friend. Mattresses.'],
    cartPush: ['Coming through!', 'Watch your toes!'],
    sweep: ['Watch your step, I just did that.', 'Ah, man. I just swept there.'],
    planespot: ['Shh! There\'s a Cessna coming in.', 'You\'re in my shot.'],
    marshal: ['You can\'t be out here.', 'Hey! Active ramp!'],
    lunch: ['This is a private bucket.', 'You new here?'],
    boxes: ['Coming through, heavy load!', 'Hey, want a job?'],
    foodCart: ['Back of the line, pal.', 'Whatcha want, friend?', 'No cutting!'],
    selfie: ['You\'re in our picture!', 'Can you move? Actually, can you take this?', 'Wait, do it again, you blinked.'],
    photo: ['You\'re in our picture!', 'Could you maybe move over a bit?'],
    drunkSing: ['Sing with us, man!', 'Hey! You know the words?'],
    neighbors: ['Help you?', 'Afternoon.'],
    argue: ['Do you MIND?', 'This is private!', 'See? Even this person thinks you\'re nuts!', 'Tell her she\'s wrong. Go on, tell her.'],
    picnic: ['Can we help you?', 'Do you want a sandwich, or...?', 'Hey, you\'re on the blanket!'],
    sunbathe: ['You\'re in my sun.', 'Do you mind?'],
    study: ['Shh. Midterm tomorrow.', 'Are you in this class?'],
    beerPong: ['You got next?', 'Hey! Mind the table!', 'You\'re bumping the table, bro!'],
    party: ['Who invited you?', 'Hey! Grab a beer!', 'Do I know you? Whatever, welcome.'],
    yardwork: ['Off the grass!', 'Mind the mower!', 'I just cut that.'],
    queue: ['Hey, no cutting!', 'Back of the line, pal.', 'There\'s a line, you know.'],
    loiter: ['Help you?', 'Got a problem?'],
    passedOut: ['Zzzzz...', 'Five more minutes, Mom.'],
    sleepGrass: ['Zzzzz...', 'Mmf. Five more minutes.'],
    stretch: ['Careful, I\'m mid-lunge.', 'Pre-run stretch. Don\'t judge.'],
    bookClub: ['Are you here for book club?', 'We\'re on chapter twelve, if you\'ve read it.', 'No spoilers, please!'],
    birdwatch: ['Shh! You\'ll scare the warbler.', 'Please, quietly. Quietly.'],
    meditation: ['Please. We are present.', 'You\'re very loud. Spiritually.'],
    bootcamp: ['You want in? Drop and give me twenty!', 'No spectators! Everybody sweats!'],
    kickboxing: ['Careful, we\'re swinging here!', 'Want to spar? Guard up!'],
    danceClass: ['Grab a spot, we\'re starting over!', 'Careful, we\'re turning!'],
    ghostStories: ['AAH! Dude, you scared the crap out of me!', 'Sit down, it\'s getting to the good part.'],
    karaoke: ['You\'re up next! Pick a song!', 'Mic\'s open!'],
    birthday: ['Want some cake?', 'Are you a friend of Dana\'s?', 'Sing with us!'],
    tailgate: ['Grab a brat!', 'Falcons fan? Say it. Say it!'],
    chess: ['Careful, don\'t kick the board.', 'You play? Winner stays on.'],
    cards: ['Deal you in?', 'Hey, no looking at my hand!'],
    sunset: ['You\'re in the sunset.', 'Come watch, it\'s almost down.'],
    dateNight: ['Um. Hi?', 'Little privacy, please?'],
    proposal: ['Not now! Not now!', 'Are you filming? Get my good side!'],
    weddingPhotos: ['Sorry, can you step out of the shot?', 'Wedding photos, just a minute!'],
    volleyball: ['Heads up, ball!', 'You want to sub in? We\'re down one.'],
    bocce: ['Careful, that\'s the pallino!', 'Don\'t step on the balls! The bocce balls!'],
    catchBall: ['Don\'t walk between us!', 'Heads up!'],
    treePlant: ['Mind the sapling!', 'Want to plant one? We have extras.'],
    metalDetector: ['Careful! You\'re standing on treasure!', 'Mind the holes, I fill them in.'],
    yardSale: ['Looking for anything in particular?', 'Make me an offer!'],
    garageBand: ['Want to be our drummer?', 'You\'re our first fan!'],
    telescope: ['Want to see Saturn?', 'Careful with the tripod!'],
    ufo: ['Did you see it?!', 'They\'re watching. They\'re always watching.'],
    lemonade: ['Lemonade? Fifty cents!', 'Cold lemonade, best on the street!'],
    bakeSale: ['Cookie?', 'Support the band!'],
    carWash: ['Need a wash? We can do shoes too.', 'Careful, it\'s slippery!'],
    tourGroup: ['Are you with the tour?', 'Stay with the group, please!'],
    campusTour: ['Prospective student? Join us!', 'Welcome to BG!'],
    gradPhotos: ['Can you take one of all of us?', 'Congrats! Wait, you didn\'t graduate.'],
    openHouse: ['Looking to buy?', 'Come see the kitchen!'],
    runClub: ['Coming for a run?', 'On your left! Oh, we\'re not moving yet.'],
    marathonCheer: ['Are you running? Go! Go!', 'Keep going! Wait, you\'re not in the race.'],
    smokeBreak: ['Got a light? No? Okay.', 'Break room\'s inside, buddy.'],
    roadCrew: ['Hard hat area!', 'Walk around, please!'],
    surveyor: ['You\'re in my sight line.', 'Can you step out of frame? Thanks.'],
    cleanup: ['Thanks for not littering!', 'Want a bag? We have extra!'],
    iceCream: ['Want a popsicle?', 'Ice cream? Cools you right down.'],
    hotdog: ['Back of the line, friend.', 'What\'ll it be?'],
    // (the other towns': townScenes.js)
    farmersMarket: ['Mind the tomatoes!', 'You break it, you bought it, friend.'],
    polka: ['Grab a partner or get out of the way!', 'Come on, dance!'],
    blacksmith: ['Whoa! Hot! That\'s hot!', 'Stand back unless you want to lose the shoes.'],
    woodChop: ['Hey! Axe! Swinging!', 'You want to lose a foot?'],
    tractorShow: ['Easy, easy, that\'s new paint.', 'No leaning on her, please.'],
    kite: ['Watch the string!', 'You walked right through my line!'],
    hulaHoop: ['Hey, I was on two hundred!', 'You made me drop it!'],
    jumpRope: ['Ow! Watch the rope!', 'You want in? Jump!'],
    cheerSquad: ['We\'re kind of in the middle of a pyramid here!', 'Excuse me! Five, six, move it, eight!'],
    marchingBand: ['Hold the line, people! March around them!', 'Halt means YOU, buddy.'],
    lineDance: ['Wrong way, partner!', 'You\'re facing the wrong wall!'],
    armWrestle: ['Hey, no distractions!', 'You want next? Get in line.'],
    quilting: ['Careful, dear, there are pins.', 'Mind the thread.'],
    whittler: ['You\'re in my light.', 'Watch your step, there\'s shavings.'],
    cornEating: ['Contestants only behind the table!', 'Sir, you are not entered!'],
    welder: ['Hey! Eyes! Don\'t look at it!', 'Get back, sparks!'],
    farmStand: ['Fresh corn?', 'Take a tomato, the bruised ones are free.'],
    pigeons: ['Shh, you\'ll scare Gerald.', 'They know me here.'],
    influencer: ['Sorry! You\'re in my video!', 'Can you, like, do that again but cooler?'],
    tiktok: ['You want in? It\'s easy!', 'You walked through the take!'],
    lostTourist: ['Excuse me, is this Bowling Green, Ohio?', 'Do you know where the stadium is?'],
    painter: ['Careful, wet paint!', 'Want a portrait? Ten minutes.'],
    chalkArt: ['Watch the drawing!', 'You stepped on the sun!'],
    bucketDrum: ['Feel the rhythm!', 'Tip the drummer!'],
    mime: ['...', '*mimes a very small, very sad face*'],
    livingStatue: ['...Psst. Tips. In the hat.', '*does not blink*'],
    magician: ['You! Pick a card!', 'Was this your card?'],
    poetry: ['*snaps*', 'Please, the poem isn\'t finished.'],
    petition: ['Sign the petition?', 'Here, I have a pen.'],
    recruiter: ['You look like you can do push-ups.', 'Free water bottle?'],
    canvasser: ['Can I count on your vote?', 'Here, have a button!'],
    adoptPet: ['Want to meet Pickles?', 'Have you ever thought about a cat? Three cats?'],
    bloodDrive: ['Got a pint to spare?', 'Free cookie!'],
    samples: ['Free sample?', 'Try one, it\'s free!'],
    sidewalkSale: ['See anything you like?', 'Everything must go!'],
    mascot: ['Want a hug from the chicken?', '*muffled* Hi!'],
    crossingGuard: ['Wait for the sign!', 'Look both ways!'],
    strike: ['Support the workers!', 'Don\'t cross the line!'],
    acapella: ['You sing? We need a bass.', '*harmonizing intensifies*'],
    gossip: ['Oh, hello, dear.', 'We were just talking about the weather.'],
    movingDay: ['Want to help? There\'s pizza!', 'Coming through with a box!'],
    leafBlower: ['SORRY! DIDN\'T SEE YOU!', 'HEY! WATCH OUT!'],
    phoneFight: ['Do you mind? I\'m on the phone!', 'Hang on. No, not you.'],
    breakupFight: ['Don\'t look at us!', 'What are YOU looking at?'],
    fratChant: ['Bro! You rushing?', 'Bro, get in here!'],
    bachelorette: ['She\'s getting married! Say congrats!', 'Take our picture!'],
    pubCrawl: ['Join the crawl!', 'Which way\'s the next bar?'],
    pizzaWait: ['Want some crust?', 'Get in line, they\'re still open!'],
    rideWait: ['Are you our driver?', 'You\'re not Dave, are you?'],
    drunkPhil: ['You! You get it. You understand.', 'Sit down, I\'m about to say something deep.'],
    comedian: ['Whoa, a heckler! Where you from?', 'Sit down, you\'re in my bit!'],
    streetDance: ['Step in the circle!', 'Show us what you got!'],
    breakdance: ['You dance? Get in!', 'Battle! Battle!'],
    cypher: ['Spit something!', 'You got bars?'],
    fortune: ['Your future awaits. Five dollars.', 'I sensed you were coming.'],
    ghostHunt: ['AAH! Oh. You\'re a person.', 'Are you... alive?']
});

/** Little things that happen to people when nobody's doing anything. See npcLife.js `_moment`. */
export const MOMENT_LINES = Object.freeze({
    trip: ['I meant to do that.', 'Who put that there?', 'Nobody saw that.', 'Good. Good. All good.', 'That crack\'s new.'],
    sneeze: ['Ah-choo!', 'Ah... ah... AH-CHOO!', 'Ahh-CHOO! Ugh. Allergies.'],
    blessYou: ['Bless you.', 'Gesundheit.', 'You good?', 'Cover your mouth, man.'],
    keys: ['Where are my keys?', 'Wallet, phone... where\'s my...', 'Did I lock the car?', 'Oh, come on. I just had it.'],
    keysFound: ['Oh. They\'re in my hand.', 'Found them.', 'Never mind.'],
    yawn: ['Ugh, long day.', 'Is it Friday yet?', 'I need a coffee.'],
    wrongWave: ['Hey! Hey, man!', 'Hey, long time no see!'],
    wrongWaveOops: ['Oh. Sorry. Thought you were someone else.', 'Oh. No. Sorry, never mind.', 'Wow. You look just like my cousin.'],
    watch: ['Where is he? He said five minutes.', 'Twenty minutes late. Again.'],
    sky: ['Was that a raindrop?', 'Is that a drone up there?', 'Looks like rain.'],
    snore: ['Zzzzz...', 'Hnnnk... shoo...', 'Mmf. No, the other one.'],
    excuse: ['Oh! Sorry.', 'Sorry, go ahead.', 'After you.', 'No, you go.', 'We could dance, or...', 'Ha, sorry. Left? Right? Okay.']
});
