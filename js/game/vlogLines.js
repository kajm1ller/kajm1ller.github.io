/**
 * js/game/vlogLines.js
 *
 * What Kaj says while he's filming a vlog (vlogger.js picks them), every line in the voice of a YouTuber talking to
 * camera. Slots, filled from what's going on: {who} (who it happened to: "this old lady"), {They} / {they} / {them},
 * {weapon}, {street}, {car}, {mph}, {stars}, {n} (how many), {drug}, {time} (morning / afternoon / tonight),
 * {place}. A line whose slots can't be filled isn't used.
 */

export const VLOG_LINES = {
    // ---- starting and stopping
    intro: [
        'Hey guys, today we\'re going to be doing a vlog!',
        'Hey guys, today we\'re going to be doing a vlog! Smash that like button.',
        'Hey guys, today we\'re going to be doing a vlog. It\'s gonna be crazy, trust me.',
        'Hey guys, today we\'re going to be doing a vlog! Make sure you\'re subscribed, let\'s get into it.',
        'Hey guys, today we\'re going to be doing a vlog. Welcome back to the channel!',
        'Hey guys, today we\'re going to be doing a vlog. We are live on {street} right now.',
        'Hey guys, today we\'re going to be doing a vlog! It\'s a beautiful {time} in Bowling Green.'
    ],
    outro: [
        'Alright guys, that\'s gonna be it for today. Like, comment, subscribe. Peace!',
        'That\'s the vlog guys! Hit that bell so you don\'t miss the next one.',
        'Okay guys that was insane. Let me know in the comments what we should do next. Peace out!',
        'And that\'s a wrap! Love you guys, see you in the next one.',
        'Alright, I gotta go, but guys, smash that like button. Seriously. Bye!',
        'That\'s it for today guys. If you made it this far, comment "Kaj" so I know you\'re a real one.'
    ],

    // ---- just going about
    walk: [
        'So right now guys we\'re just walking down {street}. Vibes are immaculate.',
        'Okay so we\'re on {street} right now, just exploring, seeing what happens.',
        'Guys I love this town. Look at {street}, it\'s so random.',
        'Quick update guys, we\'re just walking. Content is content.',
        'Okay chat, what should we do next? Let me know in the comments.',
        'Guys don\'t forget to subscribe, we\'re trying to hit a million this year.',
        'This video is sponsored by absolutely nobody. Anyway.',
        'If you\'re new here, welcome to the channel. This is just what we do.',
        'Guys I genuinely have no plan right now. That\'s the best kind of vlog.',
        'Walking down {street} like I own the place. Which, I kind of do.',
        'I feel like something crazy is about to happen guys. I can feel it.',
        'Guys the energy on {street} right now is unreal.',
        'Let me know in the comments where you\'re watching from.',
        'Okay real talk guys, I think this might be the best vlog yet.'
    ],
    stand: [
        'Okay guys we\'re just chilling right now. Vibing.',
        'I\'m just standing here guys. Contemplating life.',
        'Guys what should we do? Seriously, I\'m open to ideas.',
        'This is the part of the vlog where I pretend to think.',
        'Alright, let me think of something insane for you guys.'
    ],
    drive: [
        'Okay guys we\'re in the {car} right now, cruising down {street}.',
        'Driving content, let\'s go! We\'re on {street} guys.',
        'Guys this {car} is honestly so smooth. Not sponsored.',
        'Okay so we\'re driving, I\'m holding the camera, this is totally safe.',
        'Guys don\'t film and drive. I\'m a professional.',
        'We\'re rolling down {street} right now, vibes are insane.',
        'This {car} goes hard guys. Look at this.',
        'Road trip vlog! Kind of. We\'re on {street}.'
    ],
    fast: [
        'Guys we are doing {mph} miles an hour right now! This is insane!',
        '{mph} miles an hour guys! The speedometer does not lie!',
        'Okay we\'re going really fast, like {mph}, I\'m not even looking at the road!',
        'Guys, {mph}. Let\'s go! Somebody call the speed limit!',
        'Oh my god we\'re flying guys, {mph} miles an hour!',
        'Chat is this too fast? {mph}? Nah.'
    ],
    jump: [
        'Wooo! Guys we just caught air!',
        'Did you see that jump guys?! We were flying!',
        'Oh my god we left the ground! Clip that!',
        'Send it! Guys we absolutely sent it!'
    ],
    night: [
        'Okay guys it\'s getting dark, this is when the real content happens.',
        'Late night vlog guys. Spooky vibes.',
        'Guys it\'s so late right now. My mom thinks I\'m asleep.'
    ],
    rain: [
        'Guys it is pouring right now. The camera is literally getting wet.',
        'Rain vlog! It\'s so moody guys, I love it.'
    ],
    armed: [
        'Okay guys so I\'ve got the {weapon} out. Just for safety.',
        'Guys look at this {weapon}. Isn\'t she beautiful?',
        'Don\'t worry guys, the {weapon} is just for content.',
        'Walking around with my {weapon}, as one does.',
        'Guys, in today\'s video I\'m holding the {weapon}. That\'s the video.'
    ],

    // ---- guns
    shootAir: [
        'Guys I\'m just shooting the {weapon} right now. It\'s so loud!',
        'Oh my god the {weapon} kicks so hard guys!',
        'Pew pew guys! Okay that was really loud.',
        'Shooting into the air for the intro guys, that\'s the brand.',
        'Guys my ears are ringing. Totally worth it.',
        'The {weapon} goes crazy guys, listen to that!'
    ],
    hit: [
        'Oh my god guys, I just shot {who}! {They}\'s still moving!',
        'Wait, did I just hit {who}? Guys I think I hit {them}.',
        'Guys I just clipped {who}. That\'s gonna leave a mark.',
        'Oops! Guys I shot {who}. {They} looks so mad right now.',
        'Okay so I just shot {who} with the {weapon}. Not my proudest moment guys.'
    ],
    kill: [
        'Wow guys, so I just shot {who}. Look at all the blood. This is crazy guys.',
        'Oh my god guys, I just shot {who}. {They}\'s not getting up.',
        'Guys, I just took out {who}. Don\'t try this at home.',
        'Wow, guys, {who} is down. Like, really down. This is wild.',
        'Okay so I just killed {who}. That\'s definitely getting the video demonetized.',
        'Guys I just shot {who} with the {weapon}. Look at that, it\'s everywhere!',
        'Oh no guys. Oh no. {who} is done. Anyway!',
        'Rest in peace to {who}. Guys, let\'s have a moment of silence. Okay, moment over.',
        'Guys, comment below if you think {who} had it coming.',
        'That was {who}, guys. Was. Past tense.'
    ],
    headshot: [
        'Headshot! Guys did you see that headshot on {who}?',
        'Oh my god, right in the head guys! {who} is done!',
        'Guys that was a clean headshot. Somebody clip that!',
        'Boom, headshot! Sorry {who}, it\'s for the content.'
    ],
    spree: [
        'Guys that\'s {n} people now. I\'ve lost count. Wait, no, it\'s {n}.',
        'Okay so that\'s {n} bodies guys. This vlog is getting out of hand.',
        '{n} people guys! Is this a record? Comment if this is a record.',
        'Guys we\'re at {n} now. My editor is going to quit.'
    ],
    killCop: [
        'Guys I just shot a cop. A cop! This is so bad.',
        'Oh my god I just took out a police officer guys. We are so cancelled.',
        'Guys the cop is down. I repeat, the cop is down.',
        'That was a cop guys. I think we\'re in trouble now.'
    ],

    // ---- fists
    punch: [
        'Guys I just punched {who}! Right in the face!',
        'Oh my god I just hit {who}. {They} did not see that coming.',
        'Fight vlog! Guys I just punched {who}!',
        'Pow! Guys did you see that? {who} felt that one.',
        'I just slapped {who}. Okay, punched. Same thing.'
    ],
    knockout: [
        'Knocked out! Guys {who} is sleeping!',
        'Guys I just knocked out {who}. One punch!',
        'And {who} is down! Guys, one hit wonder!',
        'Oh my god, {who} is out cold guys. Nighty night.'
    ],

    // ---- cars
    runOver: [
        'Oh my god guys I just ran over {who}! Did you hear that?',
        'Guys I just hit {who} with the {car}. They went flying!',
        'Oops! Guys, {who} just went under the {car}.',
        'Wow guys, I just ran over {who}. That was so loud.',
        'Did I just run over {who}? Guys I think I just ran over {who}.',
        'Speed bump! Wait, guys, that was {who}.',
        'Guys {who} came out of nowhere! Okay, I was on the sidewalk.'
    ],
    crash: [
        'Oh my god guys we just crashed! Is everyone okay? I\'m okay.',
        'Guys we just hit something! The {car} is so messed up.',
        'Ow! Guys, we crashed. That is not good.',
        'Oops, guys, we crashed the {car}. My insurance is gonna be so mad.',
        'Bang! Guys did you feel that? The camera did.',
        'Guys we totally just crashed. Keep that in the video.',
        'Okay that was my fault guys. That was totally my fault.'
    ],
    bigCrash: [
        'Guys, guys, GUYS! We just totaled the {car}!',
        'Oh my god that was the biggest crash ever guys. I think I broke something.',
        'Guys my whole body hurts. The {car} is destroyed!',
        'That was insane guys! The {car} is literally crumpled!'
    ],
    carBoom: [
        'Guys the car just blew up! Did you see that explosion?!',
        'Oh my god it exploded! Guys, it exploded!',
        'Boom! Guys that car is gone! That was so loud!',
        'Guys there\'s fire everywhere! This is insane!'
    ],
    explosion: [
        'Guys did you see that explosion?! Massive!',
        'Oh my god, something just blew up guys!',
        'Explosion! Guys, that was way too close!'
    ],
    // ---- what the rear camera's pointed at (game.html vlogSights)
    seeBody: [
        'Uh, guys. There\'s a body. Right there. Are we seeing this?',
        'Okay chat, is that... yeah, that\'s a dead body. Bowling Green is wild.',
        'Guys don\'t look. Actually, look. That\'s {who} and nobody\'s home.',
        'Content warning guys, there is a literal corpse on {street}.',
        'Yo is {who} okay? Nope. Definitely not okay.',
        'Guys I think we found a body. This is not the vlog I planned.'
    ],
    seeHeadless: [
        'Guys. Guys. {who} has no head. Where is the head?',
        'That body is missing a whole head, chat. I\'m gonna be sick.',
        'Okay so that person\'s head is just gone. YouTube is gonna demonetize this.'
    ],
    seeBurning: [
        'Yo, {who} is literally on fire right now!',
        'Guys {who} is burning! Somebody get a fire extinguisher! Not me though.',
        'Is anyone else seeing this? That person is on FIRE.'
    ],
    seeImogen: [
        'Guys, say hi to Imogen! She\'s been following us around.',
        'Chat, Imogen is here. Don\'t ask questions.',
        'Okay so that\'s Imogen. She\'s a flat picture and she floats. Normal day.'
    ],
    seeWeird: [
        'Chat, what is {who} doing? I genuinely can\'t tell.',
        'Okay this is the weirdest thing I\'ve seen all day. Look at {who}.',
        'Guys only in Bowling Green. Look at this.',
        'I don\'t know what {who} is on but I want some.',
        'Is this a bit? Is {who} doing a bit? Chat, help me out.',
        'Should I go talk to {who}? Comment below.'
    ],
    seeShow: [
        'Oh this is sick, guys look at {who} go!',
        'Street performer alert! Somebody tip {who}, not me, I\'m broke.',
        'Okay {who} has talent. Respect.',
        'Guys we stumbled on a whole show right here on {street}.'
    ],
    seeRow: [
        'Ooh, drama! Chat, {who} is going at it.',
        'Guys there\'s an argument happening, let\'s, uh, observe. Respectfully.',
        'Somebody\'s getting broken up with right now, I can feel it.',
        'Okay this is getting heated over there. Grab the popcorn.'
    ],
    seeCarFire: [
        'Guys that {car} is on fire! It\'s gonna blow, it\'s gonna blow!',
        'Is that car on fire? That car is on fire. Back up, back up.',
        'Chat, that {car} is cooked. Literally.'
    ],
    seeWreck: [
        'Oof, look at that {car}. Totaled. Insurance is not covering that.',
        'Guys there\'s a wrecked {car} right there. Somebody had a bad day.',
        'That {car} has seen better days, haha.'
    ],
    seeNiceCar: [
        'Yo, look at this {color} {car}! That\'s a clean whip.',
        'Guys this {car} is gorgeous. Dream car right there.',
        'Okay that {color} {car} is fire. When I hit a million subs, that\'s mine.',
        'Chat, rate this {car} out of ten. I\'m saying nine.',
        'Somebody in Bowling Green has money. Look at that {car}.'
    ],
    seeOddCar: [
        'Is that a {car}? Who drives that? Respect though.',
        'Guys look at this {car}. Interesting choice.',
        'A {color} {car}. Bold. Very bold.'
    ],
    seeCopCar: [
        'Cop car, guys. Act natural.',
        'Okay there\'s police right there, everybody be cool.',
        'Chat, should we wave at the cops? Nah.'
    ],
    seeCop: [
        'Officer! Say hi to the chat! No? Okay.',
        'There\'s a cop right there guys, be normal.',
        'Guys we have police presence. Totally normal vlog, nothing to see here.'
    ],
    seeMedic: [
        'Paramedics are here, guys. Something went down.',
        'Shoutout to the paramedics, real heroes. Don\'t look at me.'
    ],
    seeSnag: [
        'Snag driver! Bro is delivering on a scooter, respect the grind.',
        'Look at this Snag guy go. I should order something.'
    ],
    seeDrunk: [
        'Somebody\'s had a few, haha. Look at {who}.',
        'Okay {who} is absolutely hammered. It\'s {time} guys!',
        'Guys {who} is walking like a baby deer, I love it.'
    ],
    seeDog: [
        'Doggo! Guys look at this dog!',
        'Can I pet your dog? Chat, I need to pet this dog.',
        'Best part of the vlog right here. Look at this pup.'
    ],

    // someone kept in shot (npcLife.js _filmed)
    filmedAsk: [
        'Say hi to the chat! No? Okay.',
        'Guys {they} just asked if I\'m filming. Yes. Obviously.',
        'Don\'t mind me, just making content.',
        'Chat, look at {who}. Say hi!'
    ],
    filmedMad: [
        'Whoa whoa, {who} is getting heated guys.',
        'Guys {who} is NOT happy right now. Keep rolling.',
        'This is public property, I can film whatever I want!',
        'Okay, {who} is mad mad. This is going in the thumbnail.',
        'Chat, should I stop filming? Nah.'
    ],
    carjack: [
        'Guys I\'m stealing this {car}. Sorry buddy!',
        'Okay so we\'re just taking this {car} guys. Grand theft vlog.',
        'Guys I just yanked this dude out of his {car}. New whip!',
        'Carjacking for the content guys. Totally legal.'
    ],
    enterCar: [
        'Okay guys we\'re getting in the {car}. Let\'s go for a ride.',
        'Hopping in the {car} guys. Seatbelt? Nah.',
        'Alright, {car} time guys. Buckle up.'
    ],
    plane: [
        'Guys we\'re in a plane! I don\'t even have a license!',
        'Flying vlog guys! Look at this view!',
        'Okay guys, I\'m flying this thing. What could go wrong?'
    ],
    pole: [
        'Guys I just took out a pole! It\'s on the ground!',
        'Oops, guys, I just knocked over a sign. The city can fix that.',
        'Guys we just plowed through a light post!'
    ],

    // ---- the police
    called: [
        'Guys, someone is calling the cops on me right now. Look at {them}!',
        'Oh my god, guys, this person is literally calling 911 on me.',
        'Guys, {who} is on the phone with the police. Snitch!',
        'Okay guys someone just called the cops. This vlog just got interesting.',
        'Guys, guys, they\'re calling the police! Should we run? Comment below.'
    ],
    wanted: [
        'Guys the cops are after me! We have {stars} stars right now!',
        'Oh no, guys, the police are coming. {stars} stars!',
        'Guys I\'m wanted by the police. This is not a drill!',
        'Police chase vlog guys! We\'re at {stars} stars!',
        'Guys I can hear the sirens. They\'re coming for us.',
        'Chat, should I run or should I stay? Okay I\'m running.'
    ],
    moreStars: [
        'Guys we just went up to {stars} stars! It\'s getting serious!',
        '{stars} stars guys! They\'re sending everyone!',
        'Okay {stars} stars, this is the most wanted I\'ve ever been guys.',
        'Guys, {stars} stars. My mom is going to see this.'
    ],
    escaped: [
        'Guys, we lost them! We actually lost the cops!',
        'And we got away guys! Easy!',
        'No more stars guys. We\'re free!'
    ],
    busted: [
        'Guys I\'m getting arrested. Don\'t forget to subscribe!',
        'Okay guys, I\'m going to jail. Like and subscribe so I can afford bail.',
        'Guys they got me. Free Kaj! Make it trend!'
    ],
    swat: [
        'Guys that\'s SWAT! They sent SWAT for me!',
        'Oh my god, guys, the SWAT team is here. That\'s so cool actually.'
    ],
    military: [
        'Guys that\'s the army! The actual army!',
        'Guys there\'s a tank. A tank! For me!'
    ],
    fbi: [
        'Guys the FBI is here. This is the end of the channel.',
        'Oh my god, the FBI, guys. Delete this. Wait, don\'t.'
    ],

    // ---- getting hurt
    hurt: [
        'Ow! Guys that hurt!',
        'Ouch! Okay, okay, I\'m fine guys.',
        'Ouch, guys, that really hurt!',
        'Ow ow ow! Keep filming guys, I\'m good.'
    ],
    lowHealth: [
        'Guys I don\'t feel so good. I\'m really hurt right now.',
        'Okay guys, if I die, it was for the content.',
        'Guys I\'m really messed up right now. Don\'t stop the recording.'
    ],
    died: [
        'Guys, I think I\'m dying. Remember to subscri-',
        'Guys, tell my fans I love th-',
        'Guys, this is the end of the vl-'
    ],

    // ---- drugs, drinks, food
    smoke: [
        'Okay guys, quick smoke break. Don\'t tell my mom.',
        'Guys I\'m having a cig. Kids, don\'t smoke. Unless you\'re me.',
        'Smoke break vlog guys. Very aesthetic.'
    ],
    weed: [
        'Okay guys, we\'re smoking a little weed for the vlog. It\'s legal-ish.',
        'Guys I\'m getting so high right now. Look at my eyes.',
        'Guys that hit was huge. I\'m coughing so much.',
        'We\'re about to be so baked guys. Stay tuned.'
    ],
    coke: [
        'Guys I just did a line. I feel incredible. Let\'s do something crazy!',
        'Okay guys, coke vlog. I can feel my heart. Is that normal?',
        'Guys my energy is through the roof right now!'
    ],
    crack: [
        'Guys I just hit the crack pipe. Oh my god. Oh my god!',
        'Okay guys, that was crack. I\'m seeing sounds.'
    ],
    meth: [
        'Guys I just smoked meth. I\'m going to be awake for three days.',
        'Meth vlog guys. Everything is so loud. Are they watching me?'
    ],
    heroin: [
        'Guys I just shot up. I feel so warm. So, so warm.',
        'Okay guys, heroin. I\'m just going to sit here. Like forever.'
    ],
    fentanyl: [
        'Guys I just did fentanyl. Kids, seriously, do not do this.',
        'Okay guys that was fentanyl. I think I\'m fading out a little.'
    ],
    ketamine: [
        'Guys I just did a key bump of ketamine. Everything is far away.',
        'K-hole vlog guys. I can\'t feel my legs. Where are my legs?'
    ],
    lsd: [
        'Guys I just took acid. Let\'s see where this goes.',
        'Okay guys, LSD. The colors are already changing. Woah.'
    ],
    shrooms: [
        'Guys I just ate shrooms. They taste so bad.',
        'Mushroom vlog guys! Give it twenty minutes.'
    ],
    dmt: [
        'Guys I\'m smoking DMT. If I don\'t come back, subscribe.',
        'Okay guys, DMT. See you on the other side.'
    ],
    salvia: [
        'Guys I\'m hitting the salvia. Everyone says it\'s crazy.',
        'Salvia vlog guys. Hold the camera for me. Wait.'
    ],
    lean: [
        'Guys I\'m sipping lean. Purple vibes.',
        'Okay guys, a little lean. Everything is so slow right now.'
    ],
    gas: [
        'Guys I\'m hitting the galaxy gas. Wah wah wah.',
        'Galaxy gas vlog guys! My voice is so weird right now.'
    ],
    drink: [
        'Cheers guys! Drinking on camera, very professional.',
        'Guys this {drug} is going down so smooth.',
        'Okay guys, one more drink. Then we\'ll do something crazy.',
        'Guys I\'m getting a little tipsy. Love you guys.'
    ],
    drunk: [
        'Guys I\'m so drunk right now. I love you. I love all of you.',
        'Guys the room is spinning. Is the room spinning?',
        'Okay guys I might be a little drunk. Just a little.'
    ],
    high: [
        'Guys I\'m so high right now. What was I saying?',
        'Okay guys, the drugs are kicking in. Everything is beautiful.',
        'Guys I can\'t feel my face. This is great content.',
        'Wait, guys, are you seeing this too?'
    ],
    // what you're on (DrugEffects.buzz): on + kind, Hard when you're gone
    onWeed: [
        'Guys I\'m like, a little high. Just a little. Don\'t tell my mom.',
        'Okay chat, the weed is hitting. Everything\'s kind of funny right now.',
        'Guys I could really go for some Taco Bell right now. Like, really.',
        'Wait, how long have I been recording? Whatever. Vibes.',
        'Guys my eyes are so red, I look like a vampire. A chill vampire.',
        'Chat, real talk, has anyone ever actually looked at a tree? Like really looked?'
    ],
    onWeedHard: [
        'Guys I\'m so baked right now. I forgot what this vlog is about.',
        'Wait. Wait. What was I saying? Chat, what was I saying?',
        'Guys I think I\'m just gonna lay down for a sec. On camera. It\'s content.',
        'I\'ve been staring at this for like ten minutes guys. Is the camera even on?',
        'Guys what if like, the vlog is watching us? Think about that.',
        'I need snacks. I need every snack. Chat, where are the snacks.'
    ],
    onStim: [
        'Okay guys we are ON today, I feel amazing, let\'s get it, let\'s go!',
        'Guys I have so much energy right now, I could run to Toledo.',
        'Chat chat chat, okay, so, okay, listen, okay.',
        'I\'m not even tired guys. I\'m never gonna be tired again.',
        'We\'re being so productive today guys. So productive. What are we doing?',
        'My jaw is doing a thing guys, ignore that, ignore that.'
    ],
    onStimHard: [
        'GUYS. GUYS. My heart is going so fast. Is that normal? That\'s normal. That\'s fine.',
        'Okay okay okay I need to clean something. Anything. Chat, what should I clean?',
        'Guys I haven\'t blinked in like six minutes, I\'m counting.',
        'I can hear my own heartbeat guys. Like in the mic. Can you hear it?',
        'Nobody\'s following me right? Chat, check behind me. Check behind me.',
        'I could talk forever guys. I\'m gonna talk forever. This vlog is never ending.'
    ],
    onMeth: [
        'Guys, guys, is somebody following me? Check behind me. Check behind me.',
        'Chat, I feel like I\'m being watched. Like, more than usual.',
        'My skin is so itchy guys. Like something\'s in there. It\'s fine.',
        'I haven\'t slept in like three days guys and I feel amazing. AMAZING.',
        'Did you hear that? Chat, did you hear that? Okay. Okay. Nothing.',
        'That car\'s been behind us forever guys. Same car. I know it.'
    ],
    onMethHard: [
        'They\'re coming. They\'re coming guys. They\'re coming!',
        'There are bugs in my skin. There are BUGS in my SKIN guys! Get them out!',
        'They\'re watching us, chat. The helicopters. The trees. Everybody.',
        'Don\'t look at them guys. Don\'t look at them. They know.',
        'Something\'s crawling under my arm. I can see it moving. Can you see it moving?',
        'I hear them in the walls guys. Whispering. Whispering my name.',
        'The shadows are following me. Turn the camera around. TURN IT AROUND.',
        'Who\'s that? WHO\'S THAT? Oh it\'s a mailbox. They\'re still coming though.',
        'They put a chip in me guys. In my arm. I\'m gonna dig it out. Kidding. Unless.',
        'Everybody\'s a cop. That lady\'s a cop. That dog\'s a cop. Chat, are you cops?'
    ],
    onOpioid: [
        'Guys I feel sooo warm right now. Like a blanket. Like a big blanket.',
        'Chat I\'m just gonna... chill... for a second...',
        'Everything\'s fine guys. Everything\'s so fine. Nothing matters.',
        'I\'m so itchy guys. Ignore that. It\'s fine. I\'m fine.',
        'Wow guys. Just wow. Okay. Okay. Wow.'
    ],
    onOpioidHard: [
        'Guys I\'m just... gonna close my eyes... for one sec...',
        'Chat... chat, are you still there... I\'m still here...',
        'Guys I can\'t... feel my... what was I...',
        'If I fall asleep, somebody... call somebody... okay...',
        'Mmm. Guys. Mmm. This is... this is the vlog.'
    ],
    onKetamine: [
        'Guys the ground is like, kind of bouncy right now.',
        'Okay chat, I feel like I\'m walking on the moon.',
        'My body is over there guys. I\'m over here. It\'s weird.',
        'Guys I think I\'m lagging in real life. Is my frame rate okay?',
        'Wait, is this a vlog or a dream? Chat?'
    ],
    onKetamineHard: [
        'Guys I\'m in the K-hole. I\'m in the hole. Don\'t come in here.',
        'I can\'t feel my legs guys, I don\'t think I have legs anymore.',
        'Chat I\'m a cube. I\'m a cube right now. Respect the cube.',
        'Everything is very far away guys. Including you. Especially you.',
        'Hello? Is anyone there? Is the camera there? Am I there?'
    ],
    onPsych: [
        'Guys the colors are so pretty right now. Look at the sky. LOOK at it.',
        'Chat I think the trees are breathing. Like actually breathing.',
        'Guys everything is so beautiful. Even that trash can. Especially that trash can.',
        'I love you guys. I love everyone. I love Bowling Green.',
        'My hands look so weird guys. Have I always had these?'
    ],
    onPsychHard: [
        'Guys I think I just understood the universe. Hold on. It\'s gone.',
        'The walls are melting guys. Is that a filter? Did I turn on a filter?',
        'Chat, I can see sound right now. I can SEE it.',
        'Guys I\'m not a person anymore. I\'m a vibe. I\'m pure vibe.',
        'Everything is connected guys. The sidewalk. Me. You. The vlog. Everything.',
        'Okay this is a lot. This is a lot. Breathe. We\'re okay. We\'re okay chat.'
    ],
    onDrunk: [
        'Guys I\'m a little tipsy. Just a little. A smidge.',
        'Okay chat, drunk vlog, let\'s go. Kidding. Unless?',
        'I\'m so funny when I drink guys. Am I funny? I\'m funny.',
        'Guys I love you. Seriously. Hic.',
        'Don\'t worry guys, I\'m not driving. Probably.'
    ],
    onDrunkHard: [
        'Guysss. Guys. I\'m so drunk right now. Where am I.',
        'Chat I think I\'m gonna throw up. Hold on. No. False alarm.',
        'Who\'s holding the camera? Oh it\'s me. It\'s always been me.',
        'The ground keeps moving guys. Stop moving, ground.',
        'I\'m not drunk you\'re drunk. You. Chat. Every single one of you.',
        'Guys, guys, guys. I forgot the vlog. What\'s the vlog. Hi.'
    ],
    // walking into Walmart (game.html, on the way in)
    enterWalmart: [
        'Okay guys, we\'re walking into Walmart. Wish me luck.',
        'Walmart vlog guys! Let\'s see what\'s going on in here today.',
        'We are entering the Walmart. Everybody act natural.',
        'Guys we\'re at Walmart. Anything can happen at Walmart.',
        'Hi greeter! Guys say hi to the greeter. Okay he\'s not here.',
        'Okay chat, Walmart run. In and out. We\'ll see.',
        'Welcome to Walmart guys. This is my second home honestly.',
        'Okay we\'re in. That AC hits different guys.'
    ],
    food: [
        'Mukbang time guys! This {drug} is so good.',
        'Okay guys, eating on camera. Very relatable.',
        'Guys this {drug} hits different.',
        'Snack break vlog guys!'
    ],

    // ---- the strange stuff
    headPop: [
        'Guys I just popped {who}\'s head with my mind! Did you see that?!',
        'Oh my god I have powers guys! {who}\'s head just exploded!',
        'Guys, I literally just made {who}\'s head go boom. With my brain!'
    ],
    lightning: [
        'Guys I just called down lightning! I\'m basically Thor!',
        'Did you see that lightning guys? That was me!'
    ],
    fire: [
        'Guys {who} is on fire! I did that with my eyes!',
        'Oh my god, guys, I set {who} on fire with my mind!'
    ],
    imogen: [
        'Guys, Imogen is here! Say hi to the vlog Imogen!',
        'Oh my god it\'s Imogen guys! She came out of nowhere!'
    ],
    chinese: [
        'Guys, everything just turned Chinese! There are dragons!',
        'Chinese Mode vlog guys! Look at the dragons in the sky!'
    ],
    tornado: [
        'Guys there\'s a tornado! A real tornado! This is the best vlog ever!',
        'Oh my god the tornado is coming right at us guys!'
    ],
    money: [
        'Guys I just found some money! Easy money!',
        'Cash money guys! We\'re rich!'
    ],
    swim: [
        'Guys we\'re swimming right now. The camera is waterproof. I think.',
        'Swim vlog guys! The water is so cold.'
    ],
    selfie: [
        'Okay guys let me flip the camera, hi guys!',
        'Hey! That\'s me guys. Looking good.',
        'Selfie cam! Hi chat!'
    ],
    rear: [
        'Okay let me show you guys what\'s going on.',
        'Look at this guys.',
        'Check this out guys.'
    ]
};
