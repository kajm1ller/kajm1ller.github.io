/**
 * js/game/streetTalk.js
 *
 * Talking to people in the street, GTA 6 style (game.html STREET TALK: hold right click with your hands free to focus on
 * someone, E greets, F angers). Each person keeps one conversation (`StreetTalk`) for good, so what you say builds on what
 * was said before: greet, greet, greet and it's hello, their small talk (npcSmallTalk.js), your answer, goodbye; anger them
 * and you go after something (their shoes, their face, their mom) and they come back at you about that; anger someone you
 * were just being nice to and it's a betrayal; greet someone you've angered and it's an apology they may not take; take it
 * back after they've forgiven you and it's worse. How they take it is their temper (`temperFor`): the timid get hurt and
 * leave or run, the normal argue and give up on you or get in your face, the tough get in your face and then swing.
 * No DOM, no three.js; test/unit/streetTalk.test.js.
 *
 *   temperFor(style, seed)                 'timid' | 'normal' | 'tough'
 *   new StreetTalk({ temper, rng, smallTalk, driver })   driver: anger goes after their car / driving (DRIVER_TOPICS)
 *   talk.move('greet' | 'anger', { moment, urgent, opener, cutOff })  -> { you, they, act, emote, cutIn, parts }
 *       moment: what they'd say about you or the moment (high, drunk at the bars...; `urgent`: always, you're overdosing);
 *       opener: a hello of theirs that suits where and when (npcTalk.js openingLine), now and then
 *       act: 'chat' (they stand and talk) | 'argue' (stand there angry) | 'inface' (come right up to you)
 *            | 'walkoff' (done, they go on their way) | 'flee' | 'fight'
 *       cutOff: you talked over them (allowed in game.html once it's heated or you're angering them): you open with a
 *       cut-in, angering that way heats them up more, and they open their answer with being cut off
 *       cutIn: they're worked up enough to talk over you (the hotter and tougher, the likelier): their line opens with it
 *       parts: { you: [...], they: [...] } the lines in their pieces (a cut-in, then the line): each is baked by itself
 *   talk.idle()        something they say into a silence while it's heated, or null
 *   talk.parting()     what they call after you when you walk off, or null
 */

/** Things to go after: what you say first, what each temper says back about it, and you pressing it. */
export const TOPICS = Object.freeze({
    shoes: {
        you: [
            "Nice shoes. Did your mom pick those out for you?",
            "Holy shit, look at those shoes. Did you lose a bet?",
            "Where the fuck did you get those shoes, a dumpster?",
            "Those shoes are so fucking ugly they're making my eyes hurt.",
            "Bro, your shoes look like they've got a fucking disease.",
            "Did you buy those shoes on purpose, or did they just happen to you?",
            "Love the shoes. Clown college let out early, dumbass?"
        ],
        tough: [
            "The fuck did you just say about my shoes?",
            "Say one more word about my shoes. One more fucking word.",
            "These shoes cost more than your whole fucking life, bitch.",
            "My shoes are gonna be up your ass in about two seconds.",
            "You wanna see what these shoes feel like? Keep talking."
        ],
        normal: [
            "What's wrong with my shoes? Who the fuck even says that?",
            "Wow. My shoes. That's what you're going with?",
            "Okay, first of all, these are comfortable. Second of all, fuck you.",
            "Dude, I didn't ask your opinion on my shoes, asshole.",
            "At least I've got shoes on my feet and not my head up my ass."
        ],
        timid: [
            "...They were on sale.",
            "My grandma got me these. She passed last year.",
            "Oh. Okay. I, um, I like them.",
            "I didn't think they were that bad...",
            "Why would you say that? They're just shoes."
        ],
        press: [
            "Yeah, your shoes. You heard me. They're fucking hideous.",
            "Payless called. They want their shit back.",
            "I'd burn those shoes if I were you. Then I'd burn the rest of you.",
            "Your shoes look like they've been through a war and lost.",
            "No, seriously, I can smell those shoes from here."
        ],
        sorry: ["Okay, the shoes are fine. They're fine. I'm sorry.", "Honestly the shoes are kind of nice. My bad, man."]
    },
    shirt: {
        you: [
            "Did you get dressed in the dark, or are you just a fucking mess?",
            "That shirt is the ugliest fucking thing I've seen all week.",
            "Who sold you that shirt? I want to fight them.",
            "Nice shirt. Did it come free with a tank of gas?",
            "Is that a shirt or a fucking cry for help?",
            "You look like a youth pastor who got divorced."
        ],
        tough: [
            "Talk about my shirt again and you'll be wearing your teeth.",
            "My shirt? Motherfucker, look at yourself.",
            "You want this shirt? Come take it off me. Go ahead.",
            "I'm gonna get your blood all over this shirt, and I'll still look better than you.",
            "Keep looking at my shirt, bitch. It's the last thing you'll see."
        ],
        normal: [
            "What the fuck is your problem with my shirt?",
            "Wow, fashion police over here. Go fuck yourself.",
            "You're dressed like that and you're talking about my shirt? Really?",
            "Okay, I'm not taking fashion advice from a guy who looks like that.",
            "Nobody asked you about my shirt, dickhead."
        ],
        timid: [
            "I... I thought it looked nice.",
            "It's my lucky shirt. Was my lucky shirt.",
            "Oh. Sorry. I'll... change it, I guess.",
            "My wife bought me this. Please don't tell her.",
            "I don't really have a lot of shirts..."
        ],
        press: [
            "Yeah, that shirt. Burn it. Burn it and then go home.",
            "That shirt makes you look like a fucking substitute teacher.",
            "Even a Goodwill would send that shitty shirt back.",
            "I've seen better shirts on a scarecrow, man.",
            "Your shirt's so ugly it's got its own zip code."
        ],
        sorry: ["Look, the shirt's fine. I was being an asshole.", "It's a good shirt. I'm sorry, dude."]
    },
    hair: {
        you: [
            "Who cut your hair, man? A fucking lawnmower?",
            "Did you do that haircut yourself, or did somebody hate you?",
            "Your hair looks like a dead fucking raccoon, bro.",
            "Nice haircut. Did you lose a fight with the barber?",
            "Holy shit, your hair. What happened? Are you okay?",
            "That hair's a whole fucking crime scene."
        ],
        tough: [
            "Say something else about my hair. I fucking dare you.",
            "I'm about to rip yours out by the roots, motherfucker.",
            "My barber's gonna love hearing how I beat your ass.",
            "You got a lot of mouth for somebody about to get dropped.",
            "My hair? Your face is gonna need a fucking barber in a second."
        ],
        normal: [
            "Wow. Fuck you too. What is wrong with you?",
            "Dude, I just got this cut. Who even talks like that?",
            "Okay, at least I have hair, asshole.",
            "Did you seriously come over here to tell me about my hair?",
            "My hair's fine. You're the problem, you fucking weirdo."
        ],
        timid: [
            "I cut it myself. I couldn't afford the place.",
            "I... I was going to get it fixed next week.",
            "My daughter did it. She's eight.",
            "Oh. Okay. I'll wear a hat, I guess.",
            "Is it really that bad? Nobody told me."
        ],
        press: [
            "Yeah, your hair. Shave it. Shave all of it. Start over.",
            "That's not a haircut, that's a fucking warning.",
            "Your hair looks like it's trying to leave your head.",
            "I've seen better hair on a fucking mop.",
            "Get a hat, man. Get two hats, you bald-looking fuck."
        ],
        sorry: ["Your hair's fine. I don't even know why I said that.", "Okay, the hair's actually not bad. Sorry, man."]
    },
    face: {
        you: [
            "Damn, man, you've got a face only a mother could tolerate.",
            "What the fuck happened to your face?",
            "You look like a thumb with fucking anxiety.",
            "Your face looks like it was described to a sketch artist by somebody who was drunk.",
            "Holy shit, you're ugly. Like, professionally ugly.",
            "Somebody should've caught you when you fell out of the ugly tree."
        ],
        tough: [
            "Keep talking about my face and I'll rearrange yours.",
            "My face? Look at your fucking face, you goblin.",
            "This face is the last thing you're gonna see, bitch.",
            "You want to see an ugly face? Wait till I'm done with yours.",
            "Bro, I will fold your face in half."
        ],
        normal: [
            "Wow. Okay. What is your fucking problem?",
            "Did you just walk up to a stranger and insult their face? Who does that?",
            "Go look in a mirror before you talk shit, asshole.",
            "Real mature. Fuck off.",
            "I can't change my face. You can change being a dick, though."
        ],
        timid: [
            "I know. I know. You don't have to say it.",
            "I was in an accident when I was a kid...",
            "People don't usually say it out loud.",
            "Okay. Wow. Okay. That's... okay.",
            "My mom says I have a nice face."
        ],
        press: [
            "Yeah, your face. It looks like a dropped lasagna.",
            "Your face could make a fucking onion cry.",
            "I'd say get a better face, but I don't think they make one for you.",
            "Put a bag on it, man. Do us all a favor.",
            "Your fucking face is the reason the bars close early."
        ],
        sorry: ["Okay, your face is fine. Good face. I'm sorry.", "That was a fucked up thing to say about your face. My bad."]
    },
    smell: {
        you: [
            "Jesus Christ, what's that smell? Oh, it's you.",
            "You smell like a fucking porta-potty in July.",
            "Have you heard of showers? They're fucking great.",
            "Bro, I can smell your ass from across the street.",
            "Did something crawl up your ass and die in there?",
            "You smell like hot garbage and broken dreams."
        ],
        tough: [
            "You're gonna smell like the fucking hospital in a minute.",
            "Get closer and smell this fist, bitch.",
            "Say I smell one more time. Go on.",
            "The only thing that stinks here is your fucking attitude.",
            "I'll make you eat the sidewalk. See how that smells."
        ],
        normal: [
            "I don't smell. You smell. You smell like an asshole.",
            "Wow. What's wrong with you, man?",
            "Okay, I just came from the gym, so fuck off.",
            "Mind your own fucking nose, dude.",
            "Who raised you? Seriously, who the fuck raised you?"
        ],
        timid: [
            "Our water got shut off. I'm sorry.",
            "I've been working a double. I didn't get a chance...",
            "Oh God. Is it bad? I'm so sorry.",
            "I'll go. I'll just go.",
            "Nobody said anything at work..."
        ],
        press: [
            "Yeah, you. You fucking stink. Flies are following you.",
            "I've smelled better shit coming out of a dog.",
            "Take a fucking bath, man. Take three.",
            "You smell like a gas station hot dog that died.",
            "Your stink has its own fucking weather."
        ],
        sorry: ["You don't smell. I'm being a dick. Sorry.", "That was me, actually. I'm sorry, man."]
    },
    walk: {
        you: [
            "Why do you walk like you just shit your pants?",
            "Nice walk, man. Did you learn that from a fucking penguin?",
            "You walk like your legs are arguing with each other.",
            "Do you always walk like that, or are you hurt?",
            "Bro walks like a lost fucking shopping cart.",
            "You walk like you're late for a funeral you're happy about."
        ],
        tough: [
            "I'll walk right over your fucking face. How's that?",
            "You're gonna be crawling in a minute, bitch.",
            "My walk? Watch me walk up and knock you the fuck out.",
            "Keep running your mouth and you won't be walking anywhere.",
            "I walk how I want. You're about to lie down how I want."
        ],
        normal: [
            "What? How I walk? What is wrong with you?",
            "Dude, I have a bad knee. Fuck you.",
            "Okay, I'm going to walk away now, like a normal person.",
            "Do you just stand here judging how people walk? Get a life.",
            "Are you seriously talking shit about my walk? Grow up."
        ],
        timid: [
            "I have a hip thing. It's a medical thing.",
            "I didn't know I walked funny...",
            "Oh. Okay. Sorry.",
            "My doctor said it would get better.",
            "I'll try to walk normal. I'm sorry."
        ],
        press: [
            "Yeah, your walk. You walk like a broken fucking lawn chair.",
            "Walk it off, man. Oh wait, you can't.",
            "You walk like you're carrying a bag of your own shit.",
            "Every step you take is a crime against legs, you shit-walking freak.",
            "Seriously, sit down. Please. For everybody."
        ],
        sorry: ["Your walk is fine, man. I'm being an asshole.", "Okay, forget the walk thing. Sorry."]
    },
    mom: {
        you: [
            "I fucked your mom last night. She said you were a disappointment.",
            "Your mom called. She said she wishes she'd swallowed.",
            "Tell your mom I said thanks for last night. She's a fucking animal.",
            "Your mom's so fat she's got her own area code.",
            "Your slutty mom's the reason the bar has a two-drink minimum.",
            "I bet your mom's real proud of you. Oh wait, no she isn't."
        ],
        tough: [
            "Leave my mother out of it before I put you in the fucking ground.",
            "You talk about my mom again and you're dead. You hear me? Dead.",
            "Oh, you're fucking done now. Nobody talks about my mom.",
            "Say her name, bitch. Say it and see what happens.",
            "My mom's gonna be at your funeral, laughing."
        ],
        normal: [
            "My mom? Really? What are you, twelve? Fuck off.",
            "Okay, a mom joke. Wow. Fuck off, man.",
            "Leave my mom out of it, you fucking loser.",
            "My mom would kick your ass, honestly.",
            "That's real classy. Go fuck yourself."
        ],
        timid: [
            "My mom's in the hospital...",
            "Please don't talk about my mom.",
            "That's... that's really not okay.",
            "My mom is a really nice lady.",
            "Why would you say that about her? You don't even know her."
        ],
        press: [
            "Yeah, your mom. She's got a great personality and nothing else.",
            "Your mom's got more miles on her than my car.",
            "Tell your mom I'm coming by again tonight.",
            "Your mom should've stayed home that night.",
            "Your whole family tree is a fucking cactus, and everybody on it's a prick."
        ],
        sorry: ["Your mom's fine. I'm sure she's great. Sorry.", "That mom thing was over the line. My bad, man."]
    },
    vibe: {
        you: [
            "You look like the kind of guy who claps when the plane lands.",
            "You've got real 'reply all' energy, you know that?",
            "Bro, you look like you still owe somebody twenty bucks.",
            "You look like you'd lose a fight to a fucking ceiling fan.",
            "You've got the energy of a wet fucking sock.",
            "You look like you microwave fish at work, you smelly prick."
        ],
        tough: [
            "You don't know shit about me, motherfucker.",
            "I'll show you some fucking energy.",
            "Keep going. Keep going and see what kind of guy I am.",
            "You've got a real big mouth for a little bitch.",
            "Yeah? You look like a guy about to get his ass beat."
        ],
        normal: [
            "What does that even mean? Fuck off.",
            "Okay, weirdo. What the fuck do you want?",
            "Do you insult strangers for fun? Is this your hobby?",
            "Bold words from the dipshit with zero friends.",
            "You don't even know me, asshole."
        ],
        timid: [
            "I... I do clap when the plane lands. Is that bad?",
            "I don't know what that means, but it sounds mean.",
            "Okay. I'll just... okay.",
            "People always tell me that.",
            "I'm trying my best, man."
        ],
        press: [
            "Yeah, you. You're the human version of a parking ticket.",
            "You look like your own dog thinks you're a piece of shit.",
            "You've got a face for radio and a voice for silence.",
            "I bet your own phone sends you to voicemail.",
            "You're the reason they put instructions on shampoo."
        ],
        sorry: ["Okay, I don't even know you. That was shitty. Sorry.", "You seem alright, honestly. My bad."]
    }
});

/** What you go after with a driver (at their window, or once they've got out): their car, how they drive. */
export const DRIVER_TOPICS = Object.freeze({
    car: {
        you: [
            "Holy shit, what is that, a car or a fucking tetanus shot?",
            "Nice car. Did you find it in a ditch or did it find you?",
            "That thing's held together with duct tape and your shitty life choices.",
            "How does it feel driving the ugliest piece of shit in Ohio?",
            "Your car looks like it's been rear-ended by God himself.",
            "I've seen nicer cars at the bottom of a lake.",
            "Bro, your car's worth less than the gas in it.",
            "Is that rust, or is the car just embarrassed to be seen with you?"
        ],
        tough: [
            "Say one more word about my car and you're going under it.",
            "This car's paid off, bitch. Can you say the same about your teeth?",
            "Talk shit about my car again. I fucking dare you.",
            "Keep running your mouth and I'll park this piece of shit on your face.",
            "You wanna see how fast this shitbox goes? Into you?"
        ],
        normal: [
            "It runs, asshole. That's all it has to do.",
            "Wow. Real original. Shitting on a guy's car. Fuck off.",
            "At least I have a car, dickhead. Enjoy the walk.",
            "It's got two hundred thousand miles on it. Show some fucking respect.",
            "My car didn't ask for your opinion and neither did I."
        ],
        timid: [
            "It's... it's all I can afford right now.",
            "It was my dad's car. Please don't.",
            "I know it's not great. I'm saving up.",
            "It gets me to work. That's all I need it to do.",
            "Oh. Okay. I kind of like it, though..."
        ],
        press: [
            "Your car's so shitty the Check Engine light just says 'why'.",
            "Seriously, sell it for scrap. You'd make like eleven dollars.",
            "That thing smells like a fucking divorce from here.",
            "I bet the radio only gets the AM station that sells gold.",
            "Your car's the reason the bus exists.",
            "Even the rust on that thing is trying to leave."
        ],
        sorry: ["Okay, the car's fine. It runs. I was being a dick.", "Honestly it's a solid car. My bad, man."]
    },
    driving: {
        you: [
            "Who the fuck taught you to drive, a blind raccoon?",
            "You drive like your license came in a cereal box.",
            "Learn to fucking drive, you absolute traffic cone.",
            "Use your fucking blinker, it's not a decoration, dumbass.",
            "You drive like you're trying to kill everyone in Ohio one intersection at a time.",
            "Hey, the gas pedal's the one on the right, grandpa.",
            "Were you texting or are you just naturally this fucking stupid?",
            "You take turns like a shopping cart with a busted wheel."
        ],
        tough: [
            "I drive just fine, you fucking pedestrian. Want me to show you?",
            "Keep talking and I'll teach you how I drive. Over you.",
            "The only bad driving today's gonna be me running your ass over.",
            "Say that to my bumper, bitch.",
            "Get the fuck out of the road before I drive like you said."
        ],
        normal: [
            "I drive fine! You're the one standing in the fucking road.",
            "Oh, you're a driving instructor now? Fuck off.",
            "Twenty years, no accidents. Well. One. Mind your business.",
            "I had the right of way, asshole. Look it up.",
            "Says the guy who probably can't even parallel park."
        ],
        timid: [
            "I'm sorry, I'm still learning.",
            "I didn't see you, I swear. I'm sorry.",
            "I'm a nervous driver, okay? I'm trying.",
            "I just got my license last month...",
            "Please don't yell, I already almost cried at that intersection."
        ],
        press: [
            "No, seriously, they should take your license and shred it in front of you.",
            "You merge like you're scared of the fucking concept of lanes.",
            "I've seen drunk deer drive better than you.",
            "You drive like the car owes you money and you're trying to kill it.",
            "Every insurance company in Ohio has your picture on a dartboard.",
            "The speed limit's a limit, not a fucking suggestion to go half of it."
        ],
        sorry: ["Okay, you drive fine. I was just being an asshole.", "My bad. Everybody drives like shit around here, it's not just you."]
    },
    license: {
        you: [
            "How the fuck did you pass your driving test? Did you blow the instructor?",
            "Did they just hand you a license because they felt sorry for you?",
            "There's no way the BMV let you drive. Did you print that license at home?",
            "You should have to retake your test every time you get behind the wheel.",
            "They give licenses to anybody now, huh? Even you."
        ],
        tough: [
            "Wanna see my license? It's in my fist.",
            "I passed my test first try, bitch. Wanna test me?",
            "Keep talking about my license and you'll need a license to walk again.",
            "Come closer and say that. I'll show you how I passed."
        ],
        normal: [
            "I passed my test like everybody else, you fucking clown.",
            "Wow. Okay. Who even talks like that?",
            "My license is fine. Your mouth's the problem.",
            "Go yell at the BMV if you're so worried about it."
        ],
        timid: [
            "I... I passed on the third try...",
            "The test was really hard for me, okay?",
            "Please, I'm just trying to get home.",
            "I'm a safe driver. I think."
        ],
        press: [
            "Your license should come with a warning label.",
            "Somebody should frame your license and hang it in a museum of mistakes.",
            "You're the reason they make the test so fucking easy now.",
            "I'm calling the BMV. They'll want to know they fucked up."
        ],
        sorry: ["Alright, you can have your license. I'm sorry.", "Honestly, I'm just mad at traffic. My bad."]
    },
    parking: {
        you: [
            "Nice parking job, dumbass. Did you just let go of the wheel and pray?",
            "You park like you're trying to take up every spot in the lot.",
            "Do you even know what the white lines are for, you fucking idiot?",
            "You can't park, you can't drive, can you do anything?",
            "I've seen shopping carts parked better than that car."
        ],
        tough: [
            "I park where the fuck I want. Wanna argue?",
            "Say that again and I'll park on you.",
            "You got a problem with my parking? Come move it then, bitch.",
            "Keep running your mouth. See what happens."
        ],
        normal: [
            "It's a parking lot, not the fucking Olympics.",
            "I was in a hurry, okay? Fuck off.",
            "There were no spots! What was I supposed to do?",
            "You're seriously yelling about parking? Get a life."
        ],
        timid: [
            "I'm really bad at parking, I'm sorry.",
            "I'll fix it, I'll fix it, okay?",
            "I tried three times. That was the best one.",
            "Sorry, I didn't think anyone would mind..."
        ],
        press: [
            "You park like you're fucking blindfolded.",
            "Your car's crooked, your life's crooked. Makes sense.",
            "I hope someone keys that piece of shit for parking like that.",
            "Seriously, the lines are right there. Right fucking there."
        ],
        sorry: ["The parking's fine, man. I'm just in a bad mood.", "It's whatever. I'm sorry I said that."]
    }
});

/** What you say. */
export const YOU = Object.freeze({
    hello: [
        "Hey, how's it going?", "Hey man, how you doing?", "What's up?", "Hey there. Nice day, huh?", "How's it going, man?",
        "Hey! How are you?", "Yo, what's good?", "Afternoon. How you doing?", "Hey, you doing alright?", "Hey, how's your day going?",
        "What's happening, man?", "Hey there, friend.", "Hey, good to see you out.", "How you holding up?", "Hey, what's new?",
        "Hi! Don't mind me, just saying hi.", "Hey, beautiful day to be out, right?", "Yo. How we doing?", "Hey, how's life treating you?",
        "Hey, nice to see a friendly face."
    ],
    followUp: [
        "So what's new with you?", "Anything interesting going on?", "So what's your story?", "What've you been up to?",
        "You from around here?", "How's everything going, really?", "So what's on your mind?", "Got anything going on today?",
        "Anything good happen lately?", "What's the word around here?", "You seem like you've got a story. What's up?",
        "Busy day?", "So what's keeping you busy?", "How's the week been?"
    ],
    wrap: [
        "Alright, well, I'll let you go. Take it easy.", "Good talking to you, man.", "Alright, have a good one.",
        "Well, it was nice meeting you.", "Take care of yourself, alright?", "Alright, I'll catch you later.",
        "Good chat. See you around.", "Alright, stay out of trouble.", "Nice talking to you. Have a good day.",
        "Okay, I gotta go. Good luck with everything.", "Alright, later, man.", "Hey, you have a good one."
    ],
    again: [
        "Hey! Me again.", "Hey, how's it going? Again.", "Hi. Hello. Hey.", "So, uh, how's it going?", "Hey. Remember me?",
        "Hi again!", "What's up? Just checking in.", "Hey, it's me. From before."
    ],
    apologize: [
        "Whoa, whoa, I'm sorry, man. I was just messing with you.", "Hey, look, I'm sorry. That was out of line.",
        "Okay, my bad. I'm sorry. I'm having a shitty day.", "I didn't mean that. Seriously, I'm sorry.",
        "Hey, relax, relax. I was joking. I'm sorry.", "Shit, okay, that was messed up. I apologize.",
        "Look, I'm an asshole. I'm sorry, okay?", "Hey, no hard feelings? I was just fucking around.",
        "Sorry, man. I don't know what got into me.", "Okay, okay. I take it back. I'm sorry.",
        "I'm sorry. That was a dick move.", "Hey, truce? I'm sorry about that."
    ],
    apologizeAgain: [
        "Come on, man, I said I was sorry.", "Seriously, I'm sorry. What else do you want?",
        "Okay, I'm really sorry. Really really.", "Look, I'm trying here. I'm sorry.", "Please, man. I'm sorry. I mean it.",
        "I feel like shit about it, okay? I'm sorry.", "Can we just start over? Hi. I'm sorry."
    ],
    apologizeAfterPsych: [
        "Okay, okay, for real this time. I'm sorry.", "Alright, that one was too far. I'm actually sorry.",
        "I know, I know. But I really mean it this time.", "Okay, I deserved that. I'm sorry. For real.",
        "I swear on my life I'm sorry this time."
    ],
    backpedal: [
        "Whoa, okay, okay. Relax. Let's not do this.", "Hey, back up, man. I don't want any trouble.",
        "Alright, alright, easy. We're cool. We're cool.", "Okay, I'm sorry. Let's just walk away from this.",
        "Hey, hey. Nobody needs to get hurt here.", "Okay, chill. I was out of line. My bad.",
        "Easy, big guy. I'm done. I'm done.", "Look, it's not worth it, man. Let's both go home.",
        "Alright, you win. I'm sorry, okay?"
    ],
    // (a driver: at their window, or once they've got out)
    openDriver: [
        "Hey, dipshit! Yeah, you, behind the wheel of that garbage!",
        "Get that piece of shit off the road before it dies on you.",
        "What the fuck are you driving, a coffin?",
        "Nice car, asshole. Did it come with a can of gas and a prayer?",
        "Hey, Mario Kart! Learn to fucking drive!",
        "Roll the window down, I want to tell you how shit you drive.",
        "Who let you out on the road, you fucking hazard?",
        "Your car's ugly and so is everything about how you drive it."
    ],
    open: [
        "What the fuck are you looking at?", "Get the fuck out of my way.", "Move, asshole.", "What's your problem, dickhead?",
        "Hey, fuck you, buddy.", "You got a fucking problem with me?", "Why don't you go fuck yourself?",
        "You look like a real piece of shit, you know that?", "Hey, dumbass. Yeah, you.", "Who the fuck do you think you are?",
        "Get out of my face before I lose my shit.", "Hey, loser. Nice shitty life.", "Why are you even here? Nobody fucking likes you.",
        "Keep walking, jackass.", "You're in my spot. Fuck off.", "Look at this fucking guy."
    ],
    betray: [
        "Actually, you know what? You're kind of a fucking idiot.", "I was just being polite. You're a piece of shit.",
        "Wait, I take it back. Fuck you.", "Honestly? I don't like you. At all.", "You know, the more I look at you, the more I hate you.",
        "I changed my mind. You can go fuck yourself.", "Sorry, I was being nice. That was a mistake. You suck.",
        "Yeah, no. Fuck you, actually.", "I thought you'd be cool. You're not. You're a fucking dweeb."
    ],
    betraySmall: [
        "Cool story. Did I fucking ask?", "Wow. That's the most boring shit I've ever heard.",
        "Nobody gives a shit, man. Holy fuck, you never stop talking.", "I'm sorry, did I ask for your life story? Shut up.",
        "That story sucked. You suck. Everything about this sucks.", "God, I wish I'd never said hi to you.",
        "I literally fell asleep standing up. Shut the fuck up.", "That's it? That's the story? Fuck off.",
        "You know what, I was just being nice. Nobody cares about any of that."
    ],
    psych: [
        "Psych! You're still a piece of shit.", "Just kidding. Fuck you.", "Haha, you believed me? Fuck off.",
        "Nah, I lied. You're still a fucking idiot.", "Did you actually think I was sorry? Dumbass.",
        "Gotcha. You really are that stupid.", "Wow, you forgave me. That's sad. Fuck you."
    ],
    escalate: [
        "Yeah? What are you gonna do about it, bitch?", "Oh, you're mad? Good. Cry about it.",
        "You heard me, dipshit. Say something.", "Come on, tough guy. Do something, you fucking pussy.", "What, you deaf? Fuck. You.",
        "I'll say it again: you're a fucking loser.", "You think I'm scared of you? Look at you.",
        "Go ahead. Swing. I fucking dare you.", "Shut your fucking mouth before I shut it for you.",
        "Keep talking shit. See where it gets you.", "You're all bark, you little bitch.", "Oh, big man. Real fucking scary.",
        "I don't give a shit how mad you are.", "Go cry to somebody who cares, asshole.",
        "You're the dumbest motherfucker on this whole street.", "Your face is pissing me off. All of it.",
        "Why are you still talking? Nobody asked you shit.", "I've met smarter fucking parking meters.",
        "You want an apology? Here it is: fuck you.", "Oh no, the little bitch is upset.",
        "I could do this all day, dumbass.", "Say one more thing. Give me a reason."
    ],
    kick: [
        "Aw, you gonna cry? Fucking pathetic.", "What, you're gonna walk away? Pussy.", "Look at you. You're shaking. Get lost.",
        "That's right, run home to mommy.", "You're too easy, man. It's not even fun.", "God, you're fucking pathetic.",
        "Don't cry, man. Actually, go ahead. Cry.", "No wonder everybody shits on you.", "Get out of here before I really get going."
    ],
    inFace: [
        "Get the fuck out of my face.", "Back up, motherfucker.", "You've got about two seconds to step back.",
        "Your breath stinks. Back the fuck up.", "Oh, you wanna go? Let's fucking go.", "Touch me and see what happens.",
        "Get out of my face before I put you on the ground.", "You're way too close, bitch.", "Do it. Fucking do it."
    ],
    // talking over them: angry, and not
    cutIn: [
        "Nah, shut the fuck up.", "Shut up, shut up, shut up.", "Let me stop you right there.", "Oh my god, shut up.",
        "Nobody fucking asked.", "Blah blah fucking blah.", "Zip it, dickhead.", "Shut your fucking mouth.",
        "Save it, asshole.", "Yeah yeah, whatever, bitch.", "Stop talking. Just stop.", "Did I ask? No I fucking didn't.",
        "Bitch, please.", "Shut it, shit-for-brains."
    ],
    cutInSoft: ["Okay, okay, hold on.", "Wait, wait, wait.", "Alright, listen.", "Hey, hey, easy.", "Look, look.", "Hang on a sec."]
});

/** What they say. */
export const THEY = Object.freeze({
    hello: [
        "Hey! Not bad, you?", "Doing alright, thanks for asking.", "Hey, good, good. How about you?", "Oh, hi! Pretty good.",
        "Can't complain. Well, I could, but I won't.", "Hey there. Living the dream.", "Doing good, man. You?",
        "Oh, hey. Yeah, it's a nice one out.", "Not too bad. Surviving.", "Hey! You're friendly. That's rare around here.",
        "Good, man. Just getting some air.", "Hi there. I'm alright. Long day, but alright.", "Hey, I'm good. How's it going?",
        "Oh! Hi. Sorry, I was in my own world.", "Doing well. Can't beat the weather.", "Hey, buddy. All good here."
    ],
    curt: [
        "...Hey.", "Do I know you?", "Yeah, hi. What do you want?", "Uh-huh.", "Not interested, man.", "I'm kind of busy.",
        "Okay. Hi.", "Can I help you with something?", "Yeah, whatever.", "Hey. You selling something?"
    ],
    wrap: [
        "You too, man. Take it easy.", "Alright, you have a good one too.", "Nice talking to you!", "Yeah, see you around.",
        "You take care now.", "Later, man.", "Good talking. Be safe out there.", "Alright, bye now!", "Peace.",
        "You too. Don't be a stranger.", "Have a good one, buddy."
    ],
    again: [
        "...We just did this.", "Uh, hi? Again?", "Okay, buddy. Bye.", "You're kind of weird, you know that?",
        "Yeah, hi. I gotta go.", "Did you forget something?", "Okay, this is getting strange.", "I already said bye, man."
    ],
    accept: [
        "...Alright. Fine. We're cool.", "Okay. Just don't do that again.", "Whatever, man. Apology accepted.",
        "Alright, alright. No harm done.", "Yeah, okay. Bad day, I get it.", "Fine. Just watch your mouth.",
        "Okay. I appreciate that, actually.", "Alright. Water under the bridge.", "Okay. We're good. I guess.",
        "Yeah, okay. Forget about it."
    ],
    refuse: [
        "Too late, asshole.", "Fuck your sorry.", "Nah, man. You meant it.", "Sorry doesn't cut it, dickhead.",
        "Shove your apology up your ass.", "You can keep your fucking sorry.", "Nope. Get the fuck away from me.",
        "I don't want your apology. I want you gone.", "Yeah, you're sorry. Sorry piece of shit.",
        "Save it, man. I know exactly what kind of asshole you are."
    ],
    acceptAfterPsych: [
        "...You've got one more chance. One.", "Fine. But I'm watching you, you fucking weirdo."
    ],
    backsDown: [
        "Yeah. That's what I fucking thought.", "Smart move. Real smart.", "Good. Walk away while you can.",
        "Yeah, you'd better back up.", "Hmph. Not worth it anyway.", "Lucky day for you, pal.",
        "That's right. Remember this.", "Yeah, I figured you'd fold."
    ],
    noBackDown: [
        "Nah, too fucking late for that.", "You started this. I'm finishing it.", "Oh, now you want to be nice? Fuck that.",
        "Nope. You're getting it now.", "You should've thought about that before, bitch."
    ],
    insulted: {
        tough: [
            "The fuck did you just say to me?", "You wanna die today? Is that it?", "Say that again. I dare you.",
            "Oh, you picked the wrong motherfucker today.", "You got a death wish, buddy?", "Keep talking, bitch. Keep talking.",
            "Who the fuck do you think you're talking to?", "Watch your fucking mouth.", "Oh, it's like that? It's fucking like that?"
        ],
        normal: [
            "Excuse me? Fuck off, man.", "What is your problem?", "Wow. Okay. Fuck you too.", "Who even says that? Asshole.",
            "Dude, what the fuck?", "Go bother somebody else, jackass.", "Seriously? Get a life.", "Real mature. Real fucking mature.",
            "You need help, man."
        ],
        timid: [
            "I... what did I do?", "Okay... sorry. I'll go.", "Please leave me alone.", "Why would you say that?",
            "I don't want any trouble.", "That's... really mean.", "I was just standing here.", "Oh. Um. Okay. I'm sorry, I guess."
        ]
    },
    betrayed: {
        tough: [
            "Oh, so you were fucking with me this whole time? Big mistake.", "One second you're all nice, next second you're a bitch. Pick one.",
            "I was being cool with you. Now you're gonna get it.", "Two-faced little shit. Come here.",
            "You smile at me then you talk shit? Oh, you're done."
        ],
        normal: [
            "Wow. I was being nice to you. What the fuck?", "Okay, what? We were having a nice conversation.",
            "Are you bipolar or just an asshole?", "Unbelievable. I thought you were cool.", "Wow. Fuck me for being friendly, I guess.",
            "Did I miss something? What the hell, man?"
        ],
        timid: [
            "I thought we were getting along...", "Oh. I thought you were being nice.", "I'm sorry I talked so much.",
            "I always do this. I always think people are nice.", "Okay. I'll stop talking now."
        ]
    },
    storyBetrayed: {
        tough: ["I tell you something and you shit on it? Big fucking mistake.", "Oh, my story bored you? Let me make it exciting."],
        normal: ["I was telling you something personal, you dick.", "You asked! You fucking asked me!", "Wow. You asked me, man. You asked."],
        timid: ["You asked me, though...", "I thought you wanted to know.", "Sorry. I talk too much. Everybody says that."]
    },
    psyched: {
        tough: [
            "I knew it. I fucking knew it.", "You made a fool of me. Now I'm gonna make a mess of you.",
            "Oh, you think that's funny? Laugh this off.", "That's it. You're fucking done."
        ],
        normal: [
            "Are you fucking kidding me? I forgave you!", "Wow. Wow. I actually believed you, you prick.",
            "You're unbelievable. You're an actual psychopath.", "Fuck me for trusting you, huh?"
        ],
        timid: [
            "Why are you doing this to me?", "I trusted you...", "I'm just going to go home now.", "Please just leave me alone."
        ]
    },
    inFace: [
        "Say that shit to my face. Go on. Say it.", "You wanna run your mouth? Run it right here.", "What? What? Say it again.",
        "I'm right here, bitch. What are you gonna do?", "Look me in the eye and say that.", "Come on, big mouth. I'm waiting.",
        "Go ahead. Say one more fucking word.", "You talk a lot of shit for somebody this close.", "Right here. Right fucking here.",
        "Why'd you get quiet? Huh? Why'd you get quiet?", "Nose to nose, bitch. Now what?", "I can smell the fear on you, motherfucker.",
        "You still got something to say? I'm right fucking here.", "Go on, push me. I want you to."
    ],
    argue: [
        "Oh, I'm the problem? You walked up to me!", "You're a real piece of work, you know that?", "Fuck you and your attitude.",
        "You think you're funny? You're not funny.", "Get the fuck out of here before I call somebody.", "Nobody likes you, man. I can tell.",
        "You're a sad little man. A sad, sad little man.", "What happened to you to make you like this?", "Go home, asshole. Go home.",
        "I swear to God, man, you're lucky there's people around.", "Who the fuck raised you? Wolves?", "Go back to whatever hole you crawled out of.",
        "You talk to everybody like this? No wonder you're alone.", "I've got a job, a wife and a life. What do you have, asshole?",
        "Say it slower, I want to remember the exact words when I tell the cops.", "You're embarrassing yourself, man. Everybody's looking."
    ],
    notWorthIt: [
        "You know what? You're not worth it.", "Fuck this. I'm out.", "I've got better shit to do than this.",
        "Whatever, man. Enjoy being a dick.", "I'm not doing this with you.", "You're not worth the jail time.",
        "Get help, man. Seriously.", "I'm leaving before I do something stupid."
    ],
    timidBreak: [
        "Please, just stop!", "Leave me alone! Somebody help!", "I'm going! I'm going!", "Why are you like this?!",
        "Okay, okay, I'm leaving!", "Somebody call the police!", "I just wanted to go home...", "Stop it! Please!"
    ],
    fight: [
        "That's it, motherfucker!", "You're fucking dead!", "Come here, you little shit!", "Alright, let's fucking go!", "I fucking warned you!",
        "You asked for it, asshole!", "Oh, you're getting it now!", "Let's dance, bitch!", "Now you've fucking done it!"
    ],
    taunt: [
        "Well? Say something, asshole.", "Cat got your tongue now?", "What, nothing? Didn't think so.", "Yeah, that's what I thought.",
        "You gonna stand there all day?", "Speak up, tough guy.", "Nothing to say now, huh?", "I'm still waiting, dipshit.",
        "Huh? Huh? What happened to all that mouth?", "Go ahead, look at your feet. Fucking coward.", "Yeah, think real hard, genius."
    ],
    parting: {
        tough: ["Yeah, walk away, bitch!", "That's right, keep walking!", "Next time I see you, you're dead!", "Run along, pussy!", "Don't come back around here!"],
        normal: ["Yeah, keep walking, asshole!", "Fucking weirdo.", "Have a shitty day!", "Good riddance!", "What a fucking creep."],
        timid: ["...Jerk.", "I hope you step in gum.", "Mean...", "Whatever."]
    },
    bye: ["Bye now!", "Take care!", "See you!", "Have a good one!"],
    // you talked over them
    cutOff: {
        tough: ["Don't you fucking interrupt me!", "I wasn't done talking, bitch!", "Cut me off again and see what happens!",
            "Who the fuck taught you manners?", "Interrupt me one more time!", "Let me finish, motherfucker!"],
        normal: ["Wow, can I fucking finish?", "Don't fucking talk over me!", "Excuse me, I was talking!", "Rude as shit, man.",
            "Are you serious? I was talking!", "Let me finish, asshole!"],
        timid: ["I-I wasn't done...", "Can I finish? Please?", "Okay, rude.", "Wow. Okay.", "You don't have to cut me off.",
            "Sorry, I was still... never mind."]
    },
    // they talk over you
    cutIn: {
        tough: ["Shut the fuck up!", "Nah, fuck that!", "Stop fucking talking!", "Shut your mouth, bitch!", "Whoa, whoa, shut up!",
            "Shut it!", "I've heard enough, motherfucker!", "Oh, fuck off!"],
        normal: ["Oh my god, shut up!", "Nope, nope, shut the fuck up!", "Are you fucking kidding me?", "Stop talking, man!",
            "Whatever, shut up!", "Okay, enough!", "Jesus Christ, shut up!", "Oh, piss off!"],
        timid: ["Okay, stop!", "Please stop talking!", "Stop, please!", "Okay, okay, enough!", "I don't want to hear it!",
            "Can you please just stop?"]
    }
});

/** How someone takes being talked to: bouncers, workers and partiers run hot, older people mostly don't. */
export function temperFor(style = 'adult', seed = 1) {
    let s = ((seed * 2654435761) >>> 0) || 1;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const r = (s >>> 0) / 4294967296;
    const tough = style === 'bouncer' ? 0.85 : style === 'worker' || style === 'partier' ? 0.45 : style === 'older' ? 0.08 : 0.28;
    const timid = style === 'older' ? 0.45 : style === 'student' ? 0.32 : 0.22;
    return r < tough ? 'tough' : r < tough + timid ? 'timid' : 'normal';
}

// (the last few picks of each list, so the same line doesn't come round straight away, even across people)
const _recent = new Map();
function pick(list, rng) {
    const seen = _recent.get(list) || [];
    let i = Math.floor(rng() * list.length);
    for (let k = 0; k < list.length && seen.includes(i); k++) i = (i + 1) % list.length;
    seen.push(i);
    while (seen.length > Math.min(8, Math.floor(list.length / 2))) seen.shift();
    _recent.set(list, seen);
    return list[i];
}


export class StreetTalk {
    /** @param {Object} o { temper, rng, smallTalk (a SmallTalkDeck, for their stories) } */
    constructor({ temper = 'normal', rng = Math.random, smallTalk = null, driver = false } = {}) {
        this.temper = temper;
        this.driver = driver;    // a driver: you go after their car and their driving (DRIVER_TOPICS)
        this.topics = driver ? DRIVER_TOPICS : TOPICS;
        this.rng = rng;
        this.deck = smallTalk;
        this.stage = 'none';     // none -> hello -> small -> smalled -> done (the friendly road)
        this.heat = 0;           // how angry they are with you
        this.warm = 0;           // how many nice things have passed
        this.last = null;        // how they took the last thing: friendly, curt, hurt, argue, inface, refused, accepted, gone
        this.topic = null;       // what you went after (TOPICS), and whether you pressed it
        this.pressed = false;
        this.small = null;       // their story (npcSmallTalk.js), once told
        this.apologies = 0;
        this.accepted = false;
        this.psyched = false;
        this.turns = 0;
    }

    _out(you, they, act, emote, last) {
        this.last = last;
        this.turns++;
        return { you, they, act, emote };
    }

    /** You say something: 'greet' or 'anger'. ctx: { moment, urgent, opener } (see the top). */
    move(kind, ctx = {}) {
        const R = this.rng, t = this.temper;
        if (ctx.cutOff && kind === 'anger' && this.heat > 0) this.heat++;   // (talking over them makes it worse)
        const r = kind === 'anger' ? this._anger() : this._greet(ctx);
        const you = [r.you], they = [r.they];
        if (ctx.cutOff) {
            you.unshift(pick(kind === 'anger' ? YOU.cutIn : YOU.cutInSoft, R));
            if (this.heat > 0 && r.act !== 'flee') they.unshift(pick(THEY.cutOff[t], R));
        }
        // worked up enough, they don't wait for you to finish
        const hot = r.act === 'argue' || r.act === 'inface' || r.act === 'fight';
        const p = hot ? { tough: 0.4, normal: 0.22, timid: 0.06 }[t] + 0.18 * Math.max(0, this.heat - 1) : 0;
        r.cutIn = !ctx.cutOff && R() < p;
        if (r.cutIn) they.unshift(pick(THEY.cutIn[t], R));
        r.parts = { you, they };
        r.you = you.join(' ');
        r.they = they.join(' ');
        return r;
    }

    _greet(ctx) {
        const R = this.rng, t = this.temper;
        if (this.last === 'inface') {
            const p = { tough: 0.35, normal: 0.65, timid: 0.9 }[t] - 0.1 * Math.max(0, this.heat - 2) - (this.psyched ? 0.3 : 0);
            if (R() < p) { this.heat = 1; return this._out(pick(YOU.backpedal, R), pick(THEY.backsDown, R), 'argue', 'crossArms', 'argue'); }
            return this._out(pick(YOU.backpedal, R), pick(THEY.noBackDown, R), 'fight', 'fist', 'fight');
        }
        if (this.heat > 0) {
            const you = this.psyched ? pick(YOU.apologizeAfterPsych, R)
                : this.apologies > 0 && this.last === 'refused' ? pick(YOU.apologizeAgain, R)
                    : this.topic && !this.apologies && R() < 0.5 ? pick(this.topics[this.topic].sorry, R) : pick(YOU.apologize, R);
            this.apologies++;
            const p = { timid: 0.7, normal: 0.55, tough: 0.35 }[t] - 0.12 * (this.heat - 1) - (this.psyched ? 0.35 : 0) - 0.12 * (this.apologies - 1);
            if (R() < Math.max(0.05, p)) {
                this.heat = 0;
                this.accepted = true;
                if (this.stage === 'none') this.stage = 'hello';
                return this._out(you, pick(this.psyched ? THEY.acceptAfterPsych : THEY.accept, R), 'chat', 'nod', 'accepted');
            }
            return this._out(you, pick(THEY.refuse, R), t === 'tough' ? 'argue' : 'walkoff', 'shake', 'refused');
        }
        if (this.stage === 'none') {
            this.stage = 'hello';
            this.warm++;
            if (ctx.moment && (ctx.urgent || R() < 0.35)) return this._out(pick(YOU.hello, R), ctx.moment, 'chat', 'nod', 'friendly');
            const curt = R() < (t === 'tough' ? 0.45 : t === 'timid' ? 0.2 : 0.15);
            return curt ? this._out(pick(YOU.hello, R), pick(THEY.curt, R), 'chat', 'crossArms', 'curt')
                : this._out(pick(YOU.hello, R), ctx.opener && R() < 0.3 ? ctx.opener : pick(THEY.hello, R), 'chat', R() < 0.5 ? 'wave' : 'nod', 'friendly');
        }
        if (this.stage === 'hello') {
            this.stage = 'small';
            this.warm++;
            this.small = this.deck ? this.deck.next() : null;
            if (!this.small) { this.stage = 'smalled'; return this._out(pick(YOU.followUp, R), pick(THEY.hello, R), 'chat', 'shrug', 'friendly'); }
            return this._out(pick(YOU.followUp, R), this.small.open, 'chat', 'shrug', 'friendly');
        }
        if (this.stage === 'small') {
            this.stage = 'smalled';
            this.warm++;
            const a = this.small.answers[Math.floor(R() * this.small.answers.length)];
            return this._out(a.say, a.reply, 'chat', R() < 0.5 ? 'laugh' : 'nod', 'friendly');
        }
        if (this.stage === 'smalled') {
            this.stage = 'done';
            return this._out(pick(YOU.wrap, R), pick(THEY.wrap, R), 'walkoff', 'wave', 'gone');
        }
        return this._out(pick(YOU.again, R), pick(THEY.again, R), 'walkoff', 'shrug', 'gone');
    }

    _anger() {
        const R = this.rng, t = this.temper;
        if (this.last === 'inface') { this.heat++; return this._out(pick(YOU.inFace, R), pick(THEY.fight, R), 'fight', 'fist', 'fight'); }
        if (this.accepted && !this.psyched) {
            // (you said sorry, they took it, and you threw it back at them)
            this.accepted = false;
            this.psyched = true;
            this.heat = 2;
            const act = t === 'tough' ? 'inface' : t === 'normal' ? 'argue' : 'walkoff';
            return this._out(pick(YOU.psych, R), pick(THEY.psyched[t], R), act, t === 'timid' ? 'facepalm' : 'point', act === 'walkoff' ? 'hurt' : act);
        }
        if (this.heat === 0 && this.warm > 0) {
            // (nice, then not: what you had going is what they're angry about)
            this.heat = 1;
            this.accepted = false;
            const story = this.small && (this.stage === 'small' || this.stage === 'smalled');
            const you = story ? pick(YOU.betraySmall, R) : pick(YOU.betray, R);
            const they = story && R() < 0.6 ? pick(THEY.storyBetrayed[t], R) : pick(THEY.betrayed[t], R);
            if (t === 'timid') return this._out(you, they, R() < 0.5 ? 'walkoff' : 'chat', 'facepalm', 'hurt');
            return this._out(you, they, 'argue', t === 'tough' ? 'point' : 'shake', 'argue');
        }
        if (this.heat === 0) {
            this.heat = 1;
            this.accepted = false;
            let you, they;
            if (R() < (this.driver ? 0.8 : 0.65)) {
                const keys = Object.keys(this.topics);
                this.topic = keys[Math.floor(R() * keys.length)];
                this.pressed = false;
                you = pick(this.topics[this.topic].you, R);
                they = pick(this.topics[this.topic][t], R);
            } else {
                you = pick(this.driver ? YOU.openDriver : YOU.open, R);
                they = pick(THEY.insulted[t], R);
            }
            if (t === 'timid') return this._out(you, they, R() < 0.5 ? 'walkoff' : 'chat', 'facepalm', 'hurt');
            return this._out(you, they, 'argue', t === 'tough' ? 'point' : 'shake', 'argue');
        }
        // already heated: it only goes up from here
        this.heat++;
        if (t === 'timid' || this.last === 'hurt') {
            const run = this.heat >= 3 || R() < 0.5;
            return this._out(pick(YOU.kick, R), pick(THEY.timidBreak, R), run ? 'flee' : 'walkoff', 'handsUp', 'gone');
        }
        const pressing = this.topic && !this.pressed;
        if (pressing) this.pressed = true;
        const you = pressing ? pick(this.topics[this.topic].press, R) : pick(YOU.escalate, R);
        if (t === 'tough') return this._out(you, pick(THEY.inFace, R), 'inface', 'fist', 'inface');
        if (this.heat <= 2) {
            if (R() < 0.3) return this._out(you, pick(THEY.notWorthIt, R), 'walkoff', 'shake', 'gone');
            return this._out(you, pressing ? pick(this.topics[this.topic].normal, R) : pick(THEY.argue, R), 'argue', 'point', 'argue');
        }
        if (R() < 0.5) return this._out(you, pick(THEY.inFace, R), 'inface', 'fist', 'inface');
        return this._out(you, pick(THEY.notWorthIt, R), 'walkoff', 'shake', 'gone');
    }

    /** Into a silence while it's heated: a taunt, or null. */
    idle() {
        return this.last === 'argue' || this.last === 'inface' ? pick(THEY.taunt, this.rng) : null;
    }

    /** You walked off: what they shout after you (angry), say (friendly), or null. */
    parting() {
        if (this.last === 'fight' || this.last === 'gone') return null;
        if (this.heat > 0) return pick(THEY.parting[this.temper], this.rng);
        return this.warm > 0 ? pick(THEY.bye, this.rng) : null;
    }
}

/** Every line, for counting and checking. */
export function allLines() {
    const out = [];
    const walk = (v) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(TOPICS); walk(DRIVER_TOPICS); walk(YOU); walk(THEY);
    return out;
}
