/**
 * js/game/npcTalk.js
 *
 * What people in town say when you talk to them (game.html talkToNearbyPedestrian), and what they say back when you answer:
 * what they open with depends on where you are, the hour, who they are and the state you're in. No DOM, no three.js;
 * test/unit/npcTalk.test.js. (At the bars at night barTalk.js has its own.)
 */
const FEMALE_NAMES = ['Sarah', 'Elena', 'Mrs. Robinson', 'Priya', 'Kayla', 'Megan', 'Tasha', 'Grace', 'Dolores', 'Hannah', 'Brianna', 'Nora', 'Linda', 'Mei', 'Destiny', 'Rosa', 'Abby', 'Courtney', 'Yolanda', 'Fatima', 'Peggy', 'Jess', 'Mrs. Kowalski', 'Tiffany', 'Aaliyah', 'Beth', 'Marisol', 'Ruth', 'Shelby', 'Ms. Okafor'];
const MALE_NAMES = ['Neighbor Dave', 'Old Man Jenkins', 'Marcus', 'Kyle', 'Tyler', 'Darnell', 'Hank', 'Mr. Patel', 'Brandon', 'Walt', 'Luis', 'Josh', 'Big Mike', 'Connor', 'Gary', 'Omar', 'Trevor', 'Earl', 'Devon', 'Mr. Nowak', 'Chad', 'Terrence', 'Vince', 'Andre', 'Cody', 'Dale', 'Jamal', 'Rick', 'Sean', 'Mr. Yoder'];

/** A person's name, the same every time. */
export function nameFor(seed, female) {
    const list = female ? FEMALE_NAMES : MALE_NAMES;
    return list[((seed >>> 0) * 7 + 3) % list.length];
}

export const TIME_LINES = Object.freeze({
    morning: ["Morning. Haven't had my coffee yet, so go easy on me.", "Up early, huh? Me too. Against my will.", "Good morning. It's too early for this, whatever this is.", "Morning! You look like you slept about as well as I did.", "Hey, do you know if the bakery's open yet?", "Beautiful morning. Enjoy it, it'll be ninety by noon.", "I swear the sun gets up earlier every day just to spite me.", "Morning. I've already been yelled at by a goose today.", "Early bird, huh? They can have the worm.", "Morning. My alarm's been going off since Tuesday, spiritually."],
    afternoon: ["Afternoon. Hot enough for you?", "How's your day going? Mine's been a whole thing.", "Nice day for it. Whatever it is you're doing.", "Hey there. Sun's out, I'm out. That's about all I've got.", "I should be at work, but here we are.", "Afternoon! You didn't see a little brown dog come through here, did you?", "This is the part of the day where I start thinking about dinner.", "Afternoon. I've been meaning to mow that lawn for three weeks.", "It's one of those days where nothing's wrong and it still feels like something is.", "Hey. You ever notice how flat it is around here? I notice every day."],
    evening: ["Evening. Getting cooler, finally.", "Sun's going down. Best part of the day around here, all that sky.", "Hey. Just walking off dinner.", "Evening! Long day?", "I love this time of day. Nobody's asking me for anything.", "Those sunsets are the one thing this flat town does better than anywhere.", "Evening. Careful out here, people drive like lunatics once it gets dark.", "Just heading home. If I can remember where I parked.", "Evening. Somebody around here is grilling and I've been following the smell.", "Quiet night so far. Don't jinx it."],
    late: ["What are you doing out this late?", "It's the middle of the night. Should I be worried about you?", "Can't sleep either, huh?", "You shouldn't sneak up on people at this hour.", "I'm just walking home. Please be normal about this.", "Nothing good happens after two in the morning, my dad always said. He was usually why.", "Do you hear that? No? Okay. Never mind.", "Late night or early morning? I lost track.", "Keep your voice down, people are sleeping.", "If you're going to rob me, I've got four dollars and a coupon."]
});

export const DISTRICT_LINES = Object.freeze({
    SUBURB: ["The HOA sent me another letter about my mailbox. It's a mailbox!", "Everybody on this street waves and nobody knows anybody's name.", "Somebody keeps letting their dog do its business on my lawn. I have a list of suspects.", "We moved out here for the quiet. Now there's a leaf blower every morning at seven.", "See that house? They've had the Christmas lights up since 2019.", "Kids around here are all right. Except the ones on the electric scooters.", "My neighbor put up a fence eight inches over the line. I measured.", "It's a nice neighborhood. Nothing ever happens, and I'd like to keep it that way.", "You thinking of buying around here? Taxes are terrible but the sidewalks are great.", "I've been power-washing the same driveway for three years.", "They keep saying they're going to fix that storm drain. They've been saying it since I had hair.", "Someone's been stealing packages on this block. I've got a camera now. It's fake, but they don't know that.", "That house on the corner sold for how much? For that? With that roof?", "Every Saturday it's the same: mow, edge, nod at Dave, go inside.", "The kids next door started a band. I've started looking at houses in other states."],
    STUDENT: ["Do you know if rent's due on the first or the fifth? Asking for me.", "My landlord says the mold is 'character.'", "There were eleven people living in that house last year. Legally, four.", "Someone stole our porch couch. Who steals a porch couch? It was wet.", "I've eaten ramen nine days in a row and I'm starting to feel it in my teeth.", "My roommate's been asleep since Thursday. I check that he's breathing.", "Parking here is a crime. Actually parking here got me a crime.", "Go Falcons, I guess. I've never been to a game. Are there games?", "I've got an exam tomorrow and I've decided not to know that.", "You a student? You look like you might be a very old student.", "We had a party last week and I still don't know whose dog that is. It lives here now.", "The guy upstairs plays the same four bars of guitar. All day. Same four bars.", "Our couch has been on the roof since homecoming. Nobody remembers how.", "I switched majors again. I'm now studying whatever has the shortest lines.", "If you see a traffic cone with a hat on it, that's ours. We'd like him back."],
    UNIVERSITY: ["Do you know where the Education Building is? I've been walking for twenty minutes.", "I'm late for class. I've been late since sophomore year.", "They raised the parking pass again. Four hundred dollars to park a mile from anything.", "Ever been to the Union? The food's not bad. The line is a way of life.", "Careful, that's a bike lane. People die in those. I've seen it. Well, I've seen a guy fall off.", "Freddie and Frieda are the only people on this campus who look happy.", "I've got a nine a.m. Who did this to me? I did this to me.", "It's so windy on this campus. There's nothing between here and Canada but corn.", "My advisor told me to 'follow my passion' and then charged me for a class on it.", "You're not faculty, are you? Okay. Then I can tell you: I didn't do the reading.", "The library's open till midnight. I live there now. I have a favorite chair.", "Did you know this used to be a teachers college? Now it's just a place to be tired.", "I'm working three jobs on campus and one of them is a study on being tired.", "If that clock tower's right, I'm in so much trouble.", "Take my advice. Never take a class that says 'writing intensive.' It's a warning."],
    BARS: ["Everything's closed till tonight. Then it's a different street entirely.", "You should see this place at two a.m. On second thought, don't.", "I sweep up down here. You wouldn't believe what I find. One shoe, always one shoe.", "Downtown's nice in the daytime. Quiet. Smells like last night though.", "I've got a hangover older than you are.", "That's where the old theatre is. Good bones, that building.", "You hungry? Everything down here's either great or a dare.", "Did you lose a phone? Everybody's lost a phone down here.", "Main Street's seen better days and worse nights.", "They do a thing in the summer, closes the whole street. The whole town's out for it.", "I parked here last Thursday. I'm still working up to going back for it.", "The bars open soon. I'm not saying I'm waiting. I'm just standing here.", "Bowling Green. Everybody asks. Yes, Ohio. No, not the other one.", "That shop's been three different shops in five years. Same sign.", "Careful on those bricks in the rain. Ask me how I know."],
    COMMERCIAL: ["You looking for something? It's all the same six stores.", "I came in for one thing and I've spent ninety dollars.", "This parking lot is designed by someone who hates me personally.", "Is that place still open? I thought it closed. Everything's closing.", "They keep building new stores next to the empty stores.", "I work over there. Please don't ask me where anything is.", "I've been circling for a space for ten minutes. There's nobody here. It's the principle.", "Prices are insane. I paid six dollars for a sandwich that was mostly an idea.", "Someone hit my door in this lot, left a note, and the note just says 'sorry.'", "Used to be a farm here. Now it's a place to buy a different kind of mattress.", "I've got a coupon for this place but it expired when I was in high school.", "Don't get the car wash. It took my mirror and gave me a towel.", "You know what this town needs? Another drive-through. Said no one.", "The wind in this parking lot has taken two of my carts.", "I'm just waiting on my wife. I've been waiting on her since 1998."],
    WOOSTER: ["Wooster Street. Everything in this town is on Wooster Street, eventually.", "Traffic on Wooster's murder at five o'clock. Twelve whole cars.", "Took me ten minutes to cross. I'm thinking of just living on this side now.", "They've been fixing this road since I was a kid. It's still broken, just differently.", "That light takes forever. I've aged at that light.", "You walking all the way to campus? In these shoes?", "I've seen every single kind of accident on this road. Twice.", "There's a good pizza place down there. Or there was. I should check.", "Student drivers, delivery guys and me. That's Wooster Street.", "You can tell it's game day by the number of people walking in the road.", "Used to be elm trees all along here, my grandfather said.", "That house has been for rent since before you were born."],
    INDUSTRIAL: ["You shouldn't be back here without a vest. Nobody's going to say anything, though.", "Twelve-hour shift, and they gave us a pizza party about it.", "It's not a bad job. It's a job, is what it is.", "Trains come through all night. You stop hearing them. Then you start hearing them everywhere else.", "We make parts for the parts that go in the things. Don't ask me which things.", "Supervisor's a kid half my age. Calls me 'chief.'", "Smell that? That's the smell of a union contract expiring.", "They automated half the line. The robots get a break room.", "Careful of the forklifts. Those guys have seen things.", "My back's been out since the Clinton administration.", "Coffee in there'll take the enamel right off your teeth.", "I've been clocked in for eleven hours and I've done about three.", "That truck's been parked there since March. Nobody knows whose it is. Nobody asks.", "You looking for work? Don't.", "I've got nineteen years in. One more and I can retire and be bored somewhere else."],
    OLDER: ["This house has been in my family since my grandfather built it. The plumbing too.", "We used to know every family on this street. Now it's all rentals and raccoons.", "These old trees'll outlast all of us. Tore up my whole sidewalk, too.", "Everything's so expensive. I remember when a house cost what a car costs now.", "Porch sitting's a lost art. Nobody just sits anymore.", "They tore down the old school. Twenty years I've been angry about that.", "My husband planted those roses in 1971. They've got more sense than he did.", "You're somebody's kid, aren't you? Whose are you?", "Town's changed. Not all for the worse. But it's changed.", "This street floods every spring, and every spring the city's surprised.", "Those sycamores were knee-high when we moved in.", "I've got more tomatoes than I know what to do with. You want tomatoes?", "It's the third time the city's dug up this sewer. I've got them on a calendar.", "I walk this block every day. Doctor's orders. Doctor's dead, but I still do it.", "You should see this street in the fall. People drive out just to look."],
    PARK: ["Nice day to be out. They just redid those trails.", "Watch for the geese. They run this place. I just pay taxes on it.", "My dog met a dog here once and now we all have to come every day.", "I come out here to think. Mostly about how I should come out here more.", "They say there's a lot of old woods out here. Used to be swamp, this whole county.", "You fish? There's supposed to be some big ones in there. Nobody's ever seen them.", "I've done four laps. I'm going to tell people I did six.", "Whoever left those picnic tables out here knows what they did to my back.", "Great Black Swamp, this all was. Took them a hundred years to drain it.", "You didn't see a frisbee come this way? It was a very good frisbee.", "I like the bench by the water. Somebody's always on it, though.", "Careful, that hill's the highest point in the county. It's about four feet.", "The kids think there's a monster in the pond. It's a very large carp, named Dennis.", "I bring bread for the ducks. You're not supposed to. Don't tell.", "I used to run here. Now I walk here and think about when I ran here."],
    TRAILER: ["Lot rent went up again. On a lot. Under a house I own.", "We've got a good little community here. Everybody's in everybody's business.", "Don't mind the dog. He's all noise. Mostly noise.", "Storm comes through, you remember real quick what you live in.", "My neighbor's been fixing that same truck for six years. It's beautiful work. Doesn't run.", "People talk about this place, but I've never once had to lock my door. Well, once.", "That's a good grill. Found it on the side of the road.", "You lost? Nobody comes back here by accident, or everybody does.", "We had a guy in number twelve who raised possums. Nice fella.", "Manager's been promising to fix this road since the pothole had a name.", "I've got a great deck. Built it myself. It's almost level.", "Everybody out here's got a project. Mine's staying out of everybody's project.", "Kids out here ride bikes till dark, the way it's supposed to be.", "I've got more wind chimes than I need. Somebody keeps giving them to me.", "See that flag? That's my neighbor's way of telling you he's got opinions."],
    AIRPORT: ["You a pilot? You've got the look of someone who's about to do something unwise.", "Little planes like that are basically a lawn mower with ambition.", "I come out here to watch them land. It's cheaper than a boat.", "Student pilots out today. Keep an eye on the sky.", "I took a lesson once. I'd like to never talk about it.", "That helicopter's been circling since lunch. Nobody says why.", "It's a real airport. There's a windsock and everything.", "My brother-in-law's got a plane. It's the only thing he's ever finished paying for.", "You can get a good view of the whole county from up there. It's all corn. But it's a good view.", "Don't stand behind that. I've seen hats go."]
});

export const STYLE_LINES = Object.freeze({
    student: ["Do you know what's on the midterm? Do you know if there's a midterm?", "I'm so far behind in everything I've started to come around the other side.", "I've got four dollars until Friday and it's Saturday.", "My mom keeps asking what I'm going to do with this degree. Same, Mom.", "Is this your first year? You seem like you still have hope.", "I just need one more elective and to stop crying in the library.", "I pulled an all-nighter and I can hear colors now.", "Do you have a charger? Or a will to live?"],
    worker: ["On my break. Fifteen minutes. Don't ruin it.", "I've been on my feet since five.", "Boss says we're a family. My family pays me more.", "Almost quitting time. It's been almost quitting time for six hours.", "Can't talk long, they've got a guy timing us.", "I've got one good knee left and they want it by Thursday.", "You need something fixed? I know a guy. I am the guy. I'm off the clock.", "My truck's older than my boss and it works harder."],
    older: ["In my day you could walk this whole town and everyone knew your name.", "Speak up, I've only got the one good ear.", "You young people walk too fast.", "I'm eighty-three. I've got opinions and a bad hip.", "My doctor says to walk every day. He says it from a chair.", "I knew your grandfather. Or somebody who looked like you.", "Don't get old. That's my advice, and nobody's ever taken it.", "They don't make anything like they used to. Including me."],
    jogger: ["Can't stop, I'm on a pace. Okay, I can stop. Please make me stop.", "Five more miles. Don't let me tell you I'm fine.", "I've got a watch that yells at me if I sit down.", "Runner's high is a lie, by the way. It's just being tired outside.", "Sorry. Just got to get my breath. Hang on. Okay. No, hang on.", "Knees are shot, but I've got a lot of nice shirts from it."],
    shopper: ["I only came in for milk, and look at me.", "You wouldn't believe what they want for eggs right now.", "I've got ice cream in this bag, so make it quick.", "I've got three coupons and a bad attitude.", "Did you see the sale? There's always a sale. Nothing's ever on it.", "I've been trying to return this for a week. I don't want it. I never did."],
    partier: ["Are you coming tonight? I don't know where. Someone knows where.", "I can't feel my face, and that's not a complaint.", "Whose house is this? Whose street is this?", "I lost my friends. I'm also not sure they were my friends.", "One more place, then home. I've said that at four places.", "Have you seen a girl named Ashley? There's a lot of them. It's fine."]
});

export const STATE_LINES = Object.freeze({
    armed: ["Whoa. Is that real? Could you, like, point it somewhere else?", "Hey, easy. I don't want any trouble.", "I'm going to be real calm, and you're going to be real calm with that thing.", "Okay. Okay. What do you want? I've got kids. I don't, but I could.", "Please don't. I just got this shirt.", "You always carry that around, or is today special?", "My wallet's in my pocket. I'm going to move very slowly.", "I saw nothing. I see nothing. I'm a very forgetful person.", "Is this a movie? Tell me this is a movie.", "You're making me real nervous, friend.", "I don't know what you think I did, but I didn't do it.", "That thing's not loaded, right? Don't answer that.", "Hey man, whatever's going on, it can't be worth all that.", "Sir, this is a sidewalk.", "I'm going to go now. Backward. Very slowly."],
    wanted: ["Hey, you're the one the cops are after, aren't you? I saw it on my phone.", "There's police everywhere. Was that you? Please say that wasn't you.", "You should not be standing here talking to me right now.", "I don't want to be seen with you. No offense. Some offense.", "They've got helicopters out. For you? What did you do?", "If they ask, I never met you. Who are you again? Exactly.", "I can hear the sirens from here. You might want to get moving.", "Look, I won't call it in. But walk away. Now.", "You've got a lot of nerve stopping to chat.", "Is it true what they're saying? Don't tell me. I don't want to know.", "Keep walking, buddy. I've got a family.", "I've seen this show. This doesn't end well for you."],
    bleeding: ["You're bleeding all over the place. Are you okay?", "Oh my God. Do you need an ambulance? You look terrible.", "You should sit down before you fall down.", "That's a lot of blood. Is that yours?", "I took a first aid class once. You need more than that."],
    repeat: ["You again? Twice in one day, that's a record.", "I already told you everything I know, which isn't much.", "You really don't have anyone else to talk to, do you?", "Hi. Still me. Still here.", "We've got to stop meeting like this.", "Are you following me? It's fine, I'm just asking.", "I feel like we're becoming friends, and I'm not sure I agreed to that.", "Back so soon? Did you forget something?", "You keep coming back. I'm starting to think you like me.", "I've got to get going sometime, you know."]
});

const REPLIES = Object.freeze({
    how: ["Can't complain. Nobody listens anyway.", "Oh, you know. Getting by. Barely, but by.", "Pretty good, actually! Something's bound to go wrong soon.", "Tired. Everybody's tired. Are you tired?", "Honestly? Thanks for asking. Nobody asks.", "I'm alive and the rent's paid. That's a good week.", "Could be worse. It has been. It'll be again.", "Better now that the sun's out.", "My back hurts and my car's making a noise. So, normal.", "Living the dream. It's a weird dream.", "Good, good. You? No, don't tell me, I've got to get going.", "I found five bucks earlier, so I'm riding high.", "Hanging in there, like that cat on the poster.", "I've been better, I've been worse, I've been to Toledo.", "Oh, I'm wonderful, I just had a very long cry in my car.", "I've had worse days. Not many. But I've had them.", "Doing fine. My kid got into college and I got a second job.", "Can't sleep, can't eat, but my lawn looks amazing.", "Not bad. I'm thinking about getting a bird.", "Great, as long as nobody asks me a follow-up question."],
    gossip: ["You hear about that comet? Knocked a crater in somebody's yard. Insurance won't touch it.", "People keep seeing a girl gliding around town. Flat, like a poster. I'm just telling you what they say.", "Those Snag scooter guys are everywhere. Somebody's been running them down for fun.", "There's a train that comes through at all hours. Nobody ever sees anyone getting on.", "My cousin swears the FBI's got flying saucers out by the airport. My cousin also sells vitamins.", "A whole house on Brookwood got shot up last month. Or it was a movie. One of those.", "They found a guy's head in the road and the police said it was 'under review.'", "Somebody's been breaking into houses around here. Bring your spare key inside.", "I heard the bars downtown are haunted. Mostly by people who graduated in 2009.", "There's a fella in a black hoodie who keeps turning up at crime scenes. Looks a bit like you, come to think of it.", "They say if you fish the quarry at night you catch things that aren't on the chart.", "I saw a guy in the street turn into a torch. Nobody touched him. Went right up.", "Some kid got thrown through a windshield on Wooster and got up and asked for his shoes.", "They're saying somebody's been lifting cars. With his mind. I don't drink anymore, but somebody should tell the guy who told me.", "The airport's got military out there all of a sudden. Nobody's saying why.", "My neighbor swears there's a white pickup that drives around downtown all night, honking at nothing.", "Someone keeps spray-painting things out by the tracks. It's getting better, honestly.", "The police station's short on cars. Something about a tank. I don't ask.", "You know that air fryer commercial? My nephew took something and says he was one for a thousand years.", "They've got a mermaid thing going on at the quarry. No. I don't know what that means either.", "Somebody got dragged out of a car on Main in broad daylight. Nobody saw a thing, naturally.", "The guy at the gas station got robbed three times last week. He's thinking of getting a gun. He's got one. A bigger one.", "I heard the water tower's empty. I also heard it's full of something else. I drink bottled.", "Someone's been knocking on doors at weird hours asking to use the phone. Don't let him in.", "There's a band you can hear playing from one of the houses out by the spawn. Nobody's ever seen the drummer."],
    moneyNo: ["I'm saving up for a sandwich myself.", "I don't carry cash. Nobody does. It's all in my phone, and my phone's dead.", "Get a job.", "If I had any, do you think I'd be walking?", "No. But I admire the confidence.", "Sorry, pal. I've got a mortgage and two ex-wives.", "Try the bank. Bring a mask.", "Not today. Or any of the other days.", "I gave at the office. I wasn't asked to. They just took it."],
    moneyYes: ["Here. Don't spend it all on the first thing you see.", "Yeah, okay. Here. Pay it forward or whatever.", "Here you go. You look like you've had a day.", "Take it. Somebody did the same for me once.", "Here. Please don't tell me what it's for."],
    nice: ["Aw. Thanks! Nobody's said anything nice to me since March.", "Oh, stop. No, don't stop.", "Well that's the best thing I've heard all week.", "You're just saying that. But keep saying it.", "Are you selling something? Okay. Thank you.", "That's very kind. I'm going to think about that all day and get suspicious.", "You've got good eyes. Bad judgment, but good eyes.", "My mother told me the same thing, and she was lying too.", "You made my day. It was a low bar, but you cleared it.", "Thanks! You're not so bad yourself. From this distance."],
    insultHurt: ["Wow. Okay. What did I ever do to you?", "That's a really awful thing to say to a stranger.", "Yeah, well. My therapist says the same thing.", "I'm having a hard enough week without this.", "You know what? You're probably right. Thanks a lot.", "Does that make you feel better? It shouldn't.", "My mother warned me about people like you. Then she became one.", "Somebody needs a hug. Not from me.", "Real nice. Is this what you do all day?", "I'm going to go now, and I'm going to feel bad about it later."],
    insultAngry: ["What did you just say to me?", "Say that again. Go on, say it again.", "You want to do this? Right here? Let's do this.", "Oh, you picked the wrong day, pal.", "I've had just about enough out of you.", "Keep talking and see what happens.", "You got a problem? You've got one now.", "Big talk. Let's see the rest of it."],
    insultScared: ["Okay, okay! I don't want any trouble!", "Whoa, I'm going! I'm going!", "Leave me alone! Somebody help!", "Please, I didn't do anything!", "You're crazy, man! Stay away from me!"],
    bye: ["Take care of yourself.", "See you around.", "All right. Stay out of trouble.", "Yeah, you too. Whatever you were going to say.", "Have a good one.", "Don't be a stranger. Or do. It's fine.", "Good talk.", "Okay, bye. Drive safe. Walk safe. Whatever you're doing.", "Later.", "Mind how you go."],
    where: {
        SUBURB: ["Just houses, friend. Houses as far as the corn. Downtown's a ways north.", "There's a park if you keep going. And a guy who sells eggs, if he likes you.", "Nothing back here but lawns. You're looking for something, go to Wooster."],
        STUDENT: ["This is all student rentals. Don't drink anything you find on a porch.", "Campus is thataway. You'll know it by the people crying in cars.", "There's a good taco place, but you've got to go when the guy's in a good mood."],
        UNIVERSITY: ["That's BGSU, all of it. The Union's got food. The library's got chairs. That's about it.", "You want the stadium? Follow the sad people in orange.", "Everything's a fifteen-minute walk from where you're parked."],
        BARS: ["Main Street's your bars. Howard's for the bands, the rest for the regret. Come back after dark.", "Everything good's within three blocks. Everything bad, too. Same places.", "You want a drink, walk any direction and stop when you hear yelling."],
        COMMERCIAL: ["It's all stores, far as you can see. Woodland Mall's still technically there.", "You can get anything out here, as long as what you want's a mattress.", "There's food down East Wooster, if you like it through a window."],
        WOOSTER: ["Wooster'll get you anywhere. Campus one way, the highway the other.", "Follow this till you hit downtown or give up.", "Gas is that way. Food's that way. I'm going that way too, so don't follow me."],
        INDUSTRIAL: ["Nothing back here but plants and trucks. Nobody'd come here on purpose.", "Tracks are over there. Stay off them. I've seen what's left.", "If you want the highway, follow the semis."],
        OLDER: ["This is the old part of town. Nice houses, bad wiring. Downtown's a short walk.", "Church is that way. Cemetery's past it. Saves on gas.", "Used to be a grocery on that corner. I still go there sometimes, out of habit."],
        PARK: ["Trails go all through here. Keep to the path; the poison ivy's aggressive.", "There's fishing down by the water, if you've got a rod.", "It's a nice park. Quiet. A guy got chased by a goose here once and he's never been the same."],
        TRAILER: ["It's just the park, friend. One way in, one way out.", "Keep to the road. Those dogs know each other, and they talk.", "Office is up front, if it's open. It isn't."],
        AIRPORT: ["That's the airport. You can't fly out of here, unless you know a guy with a plane.", "The hangars are that way. They don't lock them like they should.", "Nothing here but small planes and big egos."]
    }
});

/** What people open with when you're on something (DrugEffects.buzz): by kind, [feeling it, gone]. */
export const BUZZ_LINES = Object.freeze({
    weed: [
        ["You smell like a Grateful Dead concert.", "Your eyes are kind of red, man. Allergies, right? Sure.", "You're smiling at me a lot. It's fine. It's a little much.", "Are you high right now? You're high right now.", "Hey. You've got snacks on your mind, I can see it from here.", "You've been staring at that tree a while. Good tree?", "Oh, you're nice and mellow today, huh?", "Whatever you're smoking, it smells expensive."],
        ["Dude. Dude. You've been standing there for like a minute.", "Your eyes are basically closed. Are you asleep standing up?", "You are so baked. Like, cartoon baked.", "You asked me that already. Twice. You're cooked.", "Go home and eat a whole pizza. Trust me.", "Bro, you're whiting out. Sit down and have a soda.", "You just laughed for ten seconds and I didn't say anything.", "Are you okay? You keep saying 'whoa' at the sidewalk."]
    ],
    stim: [
        ["You're bouncing a lot. Like, a lot.", "Whoa, slow down, you're talking a mile a minute.", "You need to blink. Like, at some point today.", "Somebody had a big morning. Or a big night. Or both.", "Why is your jaw doing that?", "You're sniffing a lot. Got a cold? Sure you do.", "Did you drink six coffees or something?", "You're very... awake. Weirdly awake."],
        ["Your pupils are the size of dinner plates. Please sit down.", "You're grinding your teeth so hard I can hear it.", "Stop vibrating! You're making me nervous!", "Whatever you're on, you're on way too much of it.", "Your heart's going, I can see it in your neck. Breathe!", "Dude, you're sweating through your shirt. It's not even hot.", "You're shaking. Like, really shaking. Do you need help?", "Have you slept this week? You look like you haven't slept this week."]
    ],
    meth: [
        ["Who are you looking for? You keep looking behind you.", "Nobody's following you, man. I promise.", "Stop picking at your arm. You're gonna make it bleed.", "Why are you whispering? There's nobody here.", "You've walked past me four times. Same loop. Four times.", "Your eyes are going everywhere. Slow down.", "Did you just check under that car? For what?", "You're scratching like crazy. You okay?"],
        ["Who's coming? Nobody's coming! Calm down!", "There's no bugs, man. There's no bugs in your skin. Stop scratching!", "You're clawing your arms bloody. Please stop.", "Nobody's watching you. There's no helicopter. Look, no helicopter.", "Get away from me, you're freaking me out!", "Stop! Stop yelling about the shadows! There's nothing there!", "When did you last sleep? Days? It's been days, hasn't it.", "The cars aren't talking to you. I swear the cars aren't talking to you."]
    ],
    opioid: [
        ["You look sleepy. Like, really sleepy.", "You okay? You're kind of swaying there.", "Your eyes are like pinholes, man.", "You're scratching a lot. Mosquitoes?", "You seem real relaxed. Too relaxed.", "Hey, you nodding off on me?", "You talk real slow, you know that?", "You look like you're melting into the ground. In a calm way."],
        ["Hey! HEY! Stay with me! Don't fall asleep!", "Your lips are kind of blue. I'm calling somebody.", "You're nodding out right here on the sidewalk. Wake up!", "Do you have Narcan on you? Does anyone have Narcan?", "Man, you can barely stand. Sit down before you drop.", "You're scaring me. Keep your eyes open, okay?", "Breathe, okay? Just keep breathing.", "You need to go to the hospital. I'm serious."]
    ],
    ketamine: [
        ["You're walking like the floor's a trampoline.", "You okay? You look really far away.", "You're kind of moving in slow motion there.", "Where'd you go just now? Your eyes left.", "You look like you're buffering.", "You're leaning. You know you're leaning?", "You good? You've got that horse-tranquilizer walk.", "Hello? Anybody in there?"],
        ["You're in the hole, aren't you. You're totally in the hole.", "Can you hear me? Blink twice if you can hear me.", "You're just staring at the ground. Like, for a long time.", "Dude, you can't even walk straight. Sit. Sit down.", "I don't think you know where you are right now.", "You're gone, man. You're on another planet.", "Your arms are doing something weird. Are you okay?", "I'm going to stand right here till you come back, okay?"]
    ],
    psych: [
        ["Your pupils are huge. Like, cartoon huge.", "You keep looking at my face like it's moving. It's not moving.", "Are you tripping? You're tripping.", "You're smiling at the clouds. Which, fair.", "You keep touching that wall. Is it a good wall?", "You're doing that thing where you stare at your hands.", "You look like you just figured out the universe.", "Whoa, you seem really... present. Too present."],
        ["Hey, it's okay. It's just a trip. It'll pass, I promise.", "What are you seeing right now? You keep ducking.", "You've been staring at that sign for five minutes.", "Breathe. You're okay. Everything's still here.", "I am not melting. I promise you I am not melting.", "Dude, you just told a mailbox you loved it.", "You're having a whole spiritual experience on Wooster Street, huh?", "Are you crying? Good crying or bad crying?"]
    ],
    drunk: [
        ["Somebody started early.", "You smell like a brewery, my friend.", "You're a little wobbly there, huh?", "Little early for that, isn't it? Or late. I don't judge.", "You've got that happy-drunk face going.", "Are you driving? Please tell me you're not driving.", "Whoa there, careful on the curb.", "You're louder than you think you are right now."],
        ["Oh, you are hammered.", "You can't even stand up straight! Go home!", "Buddy, you need some water and a bed.", "Do NOT drive like this. Give me your keys. Do you have keys?", "You're slurring so bad I can barely understand you.", "You're gonna throw up. I can see it coming. Not on me.", "How much have you had? Don't answer that.", "Sit down before the sidewalk comes up and gets you."]
    ]
});

/** What they say back to small talk while you're on something. */
export const BUZZ_REPLIES = Object.freeze({
    weed: ["Pretty good. Not as good as you, apparently.", "Man, you're not gonna remember any of this, are you?", "I'll tell you, but you have to promise to stop giggling.", "You keep looking at my shoes. They're just shoes.", "There's a gas station that way, if you need chips. You need chips."],
    stim: ["Why are you asking so fast?", "Okay, one question at a time, you're machine-gunning me here.", "You're not even listening. You're already asking the next thing.", "Breathe between words. It helps.", "You asked me that four seconds ago."],
    meth: ["Why do you keep looking over your shoulder?", "Who's 'they'? You keep saying 'they.'", "Nobody's out there, man. It's just us.", "Quit scratching, you're bleeding.", "I'm not a cop. Why would I be a cop? I'm not wearing a wire."],
    opioid: ["...Are you still awake? You asked me something.", "Hey, eyes up here. Stay with me.", "You trailed off halfway through that one.", "Sorry, you mumbled. Want to try again?", "You should really sit down somewhere safe."],
    ketamine: ["You asked that to the wall, but I'll answer it.", "Are you talking to me or to the sky?", "I'll wait while you come back. Take your time.", "You said that like it was a whole other language.", "I don't think you're actually here for this conversation."],
    psych: ["The colors are not doing anything. I promise.", "That's a very deep question for a Tuesday.", "Don't look at my face too long, you'll freak yourself out.", "I'm just a person, man. I'm not a sign from the universe.", "Yeah, the trees are breathing. Sure. Go with it."],
    drunk: ["You already asked me that. You're drunk.", "Okay, buddy. Drink some water.", "Ha. You're a mess. A friendly mess.", "Are you gonna remember me tomorrow? No.", "Let's get you a cab, okay? Somebody get this guy a cab."]
});

/** What people say about where you both are: Walmart, its lot, or the business you're next to ({place}). */
export const PLACE_LINES = Object.freeze({
    walmart: ["I came in for one thing. One. Look at this cart.", "Everybody in Bowling Green is in this Walmart right now.", "Have you seen where they moved the batteries? Nobody has.", "Only two lanes open again. Twenty registers, two lanes.", "I've seen three people I went to high school with in here. Kill me.", "The self-checkout yelled at me about an unexpected item. It was my hand.", "Walmart at this hour. We've all made choices.", "Don't go down the cereal aisle, some kid's having a whole meltdown.", "I've been in here two hours. I think I live here now.", "Is it just me or is it always freezing in here?"],
    walmartLot: ["Can't find my car. It's a silver SUV. They're all silver SUVs.", "Somebody left a cart in the only good spot again.", "You heading into Walmart? Godspeed.", "This lot's bigger than my whole hometown.", "Watch out, people back out of spots here like they're mad at the world.", "Somebody's been doing donuts in this lot every night this week."],
    food: ["You eating at {place}? Get the fries, don't get the rest.", "I've been to {place} three times this week. I'm not proud.", "{place} is pretty good if you're hungry enough.", "Line at {place} is out the door again.", "Smells good over here, huh? {place} does that to you."],
    gas: ["Did you see gas prices at {place}? Highway robbery.", "{place} has the good taquitos. The ones that have been rolling since Tuesday.", "Filling up? Pump four at {place} eats your card.", "I only stop at {place} for the scratch-offs. Never won.", "{place} at night is a whole different crowd."],
    bank: ["Going into {place}? Good luck, the line's forever.", "{place} charged me a fee for having no money. Explain that.", "I just need to deposit a check. At {place}, that's a whole afternoon.", "Don't look at me like that, I'm not robbing {place}.", "{place}'s got free lollipops. That's the only reason I bank here."],
    car: ["You getting your car fixed at {place}? Bring snacks, you'll be waiting.", "{place} told me it'd be an hour. That was yesterday.", "My check engine light's been on since 2019. {place} says it's fine.", "They want how much at {place}? For a tire?", "{place}'s alright. They only lie to you a little."],
    store: ["You shopping at {place}? They've got everything and nothing.", "I've never actually been inside {place}. Twenty years.", "{place} had a sale last week. I missed it. I always miss it.", "Is {place} even still open? Lights are on, so maybe.", "My cousin works at {place}. Don't tell him you saw me."]
});

/** Something about you being on something, or null (feeling it: half the time; gone: most of the time). */
export function buzzLine(b, R = Math.random) {
    if (!b || !BUZZ_LINES[b.kind] || R() >= (b.tier > 1 ? 0.85 : 0.5)) return null;
    return pick(R, BUZZ_LINES[b.kind][b.tier > 1 ? 1 : 0]);
}

/** Something about the place (c.place: { kind, name }), or null. */
export function placeLine(place, R = Math.random) {
    const list = place && PLACE_LINES[place.kind];
    return list ? pick(R, list).replace(/\{place\}/g, place.name) : null;
}

/** What you can say back. */
export const CHAT_OPTIONS = Object.freeze([
    { id: 'how', label: '"How\'s it going?"' },
    { id: 'where', label: '"What\'s around here?"' },
    { id: 'gossip', label: '"Heard anything interesting lately?"' },
    { id: 'money', label: '"Got any spare change?"', once: true },
    { id: 'nice', label: '"You look great today."', once: true },
    { id: 'insult', label: '"You look terrible. Get lost."' },
    { id: 'bye', label: '"See you."' }
]);

const pick = (R, list) => list[Math.floor(R() * list.length) % list.length];

/** Which part of the day it is. */
export function timeOfDay(hour) {
    return hour < 5 ? 'late' : hour < 11 ? 'morning' : hour < 17.5 ? 'afternoon' : hour < 22 ? 'evening' : 'late';
}

/**
 * What someone opens with. @param {Object} c { district, hour, style, armed, wanted, hurt, count (times you've talked) }
 * State first (a gun or a chase is what they're looking at), then a mix of the place, the time and who they are.
 */
export function openingLine(c, R = Math.random) {
    if (c.armed) return pick(R, STATE_LINES.armed);
    if (c.hurt) return pick(R, STATE_LINES.bleeding);
    if (c.wanted) return pick(R, STATE_LINES.wanted);
    if (c.count > 0 && R() < 0.35) return pick(R, STATE_LINES.repeat);
    if (c.place && R() < (c.place.kind === 'walmart' ? 0.7 : 0.45)) return placeLine(c.place, R);
    if (c.town && R() < 0.3) return inTown(R, TOWN_LINES.open, c.town);
    const d = DISTRICT_LINES[c.district], s = STYLE_LINES[c.style], r = R();
    if (d && r < 0.42) return pick(R, d);
    if (s && r < 0.68) return pick(R, s);
    return pick(R, TIME_LINES[timeOfDay(c.hour === undefined ? 12 : c.hour)]);
}

/** Said in one of Ohio's other towns (c.town: { name, known: what it's known for }). */
export const TOWN_LINES = Object.freeze({
    open: ["Haven't seen you around {town} before.", "You're not from {town}, are you? It's the shoes.", "Welcome to {town}. You blinked, you missed half of it.", "{town} born and raised. Don't hold it against me.", "You here for the {known}? Everybody's here for the {known}.", "Everybody in {town} knows everybody in {town}. So who are you?", "My cousin moved off to Columbus. Came right back to {town} in a year."],
    where: ["This is {town}. Downtown's where the shops are, and the bars are right beside it.", "You're in {town}, hon. We're known for the {known}.", "{town}, Ohio. If you want something to do, ask about the {known}.", "Middle of {town}. Shops one way, factory the other, and a bar whichever way you go."]
});
const inTown = (R, l, t) => pick(R, l).replace(/\{town\}/g, t.name).replace(/\{known\}/g, pick(R, t.known));

/** The options still open in a conversation that's had `said` said in it. */
export function chatOptions(said = new Set()) {
    return CHAT_OPTIONS.filter((o) => !(o.once && said.has(o.id)));
}

/**
 * They answer. Returns { text, outcome }: outcome null (carry on), 'end', 'money' (+ amount), 'fight' or 'flee'.
 * @param {Object} c as openingLine, plus `tough` (0..1 how much they'll take)
 */
export function chatReply(id, c = {}, R = Math.random) {
    // (on something: small talk keeps coming back round to the state you're in)
    if (c.buzz && BUZZ_REPLIES[c.buzz.kind] && (id === 'how' || id === 'where' || id === 'gossip' || id === 'nice') && R() < (c.buzz.tier > 1 ? 0.55 : 0.3)) {
        return { text: pick(R, BUZZ_REPLIES[c.buzz.kind]), outcome: null };
    }
    switch (id) {
        case 'how': return { text: pick(R, REPLIES.how), outcome: null };
        case 'where': {
            if (c.place && R() < 0.6) return { text: placeLine(c.place, R), outcome: null };
            if (c.town) return { text: inTown(R, TOWN_LINES.where, c.town), outcome: null };
            const list = REPLIES.where[c.district] || REPLIES.where.SUBURB;
            return { text: pick(R, list), outcome: null };
        }
        case 'gossip': return { text: pick(R, REPLIES.gossip), outcome: null };
        case 'money':
            if (R() < 0.22) return { text: pick(R, REPLIES.moneyYes), outcome: 'money', amount: 1 + Math.floor(R() * 10) };
            return { text: pick(R, REPLIES.moneyNo), outcome: null };
        case 'nice': return { text: pick(R, REPLIES.nice), outcome: null };
        case 'insult': {
            if (c.armed) return { text: pick(R, REPLIES.insultScared), outcome: 'flee' };
            const r = R(), tough = c.tough === undefined ? 0.25 : c.tough;
            if (r < tough) return { text: pick(R, REPLIES.insultAngry), outcome: 'fight' };
            if (r < tough + 0.2) return { text: pick(R, REPLIES.insultScared), outcome: 'flee' };
            return { text: pick(R, REPLIES.insultHurt), outcome: 'end' };
        }
        default: return { text: pick(R, REPLIES.bye), outcome: 'end' };
    }
}

/** Someone squaring up to you sees the gun. */
export const GUN_SCARED = Object.freeze(['Oh shit!', 'Oh shit, he\'s got a gun!', 'Whoa, whoa, whoa! Oh shit!', 'Nope. Nope. Nope!', 'Holy shit, run!', 'Oh, hell no!', 'I was just kidding, man! Oh shit!', 'Okay, you win! You win!', 'Shit, shit, shit!', 'I\'m out! I\'m out!', 'Oh my God, he\'s got a gun!', 'Hey, hey! We\'re cool! We\'re cool!', 'Not worth it, not worth it!', 'Screw this!']);
/** ...and has one of their own. */
export const GUN_DRAW = Object.freeze(['Oh, you\'ve got a gun? So do I.', 'You think you\'re the only one who\'s armed?', 'Wrong guy, pal.', 'This is Ohio, buddy. Everybody\'s got one.', 'You pull that on me? Big mistake.', 'Oh, it\'s like that? Fine.', 'Let\'s see how you like it.', 'You should\'ve kept walking.', 'I\'ve been waiting for this my whole life.', 'Go ahead, then. Let\'s do it.', 'You shoot at me? I shoot back.', 'My turn.']);

/** All a Snag driver has to say, to anyone, about anything. */
export const SNAG_LINES = Object.freeze(['SNAG.', 'SNAG!', 'SNAG. SNAG.', 'Snag.', 'SNAG SNAG SNAG.', 'SNAG?', 'SNAG. SNAG. SNAG. SNAG.', '...SNAG.', 'SNAG SNAG.']);
/** Sometimes with more A's in it than it needs. */
export const snagLine = (R = Math.random) => (R() < 0.3 ? `SN${'A'.repeat(2 + Math.floor(R() * R() * 22))}G${R() < 0.5 ? '!' : '.'}` : pick(R, SNAG_LINES));

/** What people call you while they're trying to hit you. */
export const FIGHT_INSULTS = Object.freeze(['Come on, you little bitch!', 'Is that all you got, bitch?', 'You hit like a bitch!', 'Come here, you little bitch!', 'You punk-ass bitch!', 'You\'re a real piece of shit, you know that?', 'I\'m gonna knock your teeth out!', 'Your mother should\'ve stayed home!', 'That\'s it? That\'s all you got?', 'My grandma hits harder than you!', 'Come on, tough guy! Come on!', 'You picked the wrong guy, asshole!', 'You\'re dead, you hear me? Dead!', 'Stand still, you coward!', 'Quit dancing around, you little bitch!', 'Look at you. Pathetic.', 'You stupid son of a bitch!', 'I\'ve had worse from a toddler!', 'Why are you crying? I barely touched you!', 'Nice hoodie, dumbass!', 'What, you want some more?', 'Bitch, I will end you!', 'You swing like you\'re swatting a fly!', 'I\'m gonna put you in the ground, jackass!', 'Who taught you to fight, your sister?', 'Say something now, big man!', 'You ain\'t shit!', 'Get up! Get up, you bitch!', 'Oh, you\'re in trouble now, asshole!', 'I\'m gonna enjoy this!']);

/** How many things there are to say (for the tests). */
export function lineCount() {
    let n = 0;
    const add = (o) => { for (const v of Object.values(o)) { if (typeof v === 'string') n++; else add(v); } };
    add(TIME_LINES); add(DISTRICT_LINES); add(STYLE_LINES); add(STATE_LINES); add(REPLIES); add(BUZZ_LINES); add(BUZZ_REPLIES); add(PLACE_LINES);
    return n;
}
