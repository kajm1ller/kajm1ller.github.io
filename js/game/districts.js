/**
 * js/game/districts.js
 *
 * The districts of the map and what life looks like in each one by day and by night: how many
 * people are out, who they are, what they're doing, how busy the streets and parking lots are.
 *
 * The boxes are in world metres (x east, z south; Main St / Wooster St is (-1829, -625)) and run
 * along Bowling Green's real streets (data/streetMap.json), placed over what OSM's buildings are
 * (data/buildings.json: campus halls, apartments, houses, shops, industry, mobile homes). They
 * tile the town without overlapping, since the streamer loads a whole box (districtStreaming.js);
 * on a shared edge the first one listed wins.
 *
 * Everything else reads the districts through:
 *   districtAt(x, z)            -> district definition (OUTSKIRTS outside every box and town)
 *   setTownRegions(fn)          -> every other town in Ohio (towns.js): fn(x, z) gives its region there, or null
 *   nightFactor(hours)          -> 0 by day, 1 at night, ramping through dusk and dawn
 *   districtProfile(d, night)   -> numbers blended between the district's day and night tables
 *   pickWeighted(table, rand)   -> a key of a { key: weight } table
 */

export const DOOR_KIND = Object.freeze({ HOUSE: 0, APARTMENT: 1, SHOP: 2, FOOD: 3, BAR: 4, CAMPUS: 5, OTHER: 6 });

const D = DOOR_KIND;

/**
 * Day and night tables per district type.
 * peds    population multiplier around the player (1 = the old city-wide default)
 * cars    share of traffic spawns accepted on these streets (0..1)
 * parked  share of parking stalls with a car in them
 * looks   who the people are ({ student, partier, adult, older, worker, shopper, athlete })
 * walkers what people on the sidewalks are up to
 * spots   what happens on grass / yard hangout spots
 * seats   chance a free bench / chair / patio seat gets someone sitting on it (0..1)
 * street  scenes on the sidewalk itself
 * doors   building kinds people head into and come out of
 * sitOut  street scenes are people sitting (on kerbs, steps, tailgates) rather than standing
 */
const TYPES = {
    STUDENT: {
        name: 'Student Residential',
        day: {
            peds: 1.05, cars: 0.75, parked: 0.55, seats: 0.6,
            looks: { student: 9, adult: 1 },
            walkers: { walk: 4, toDoor: 3, fromDoor: 3, walkGroup: 2, jog: 0.6, toCar: 0.6 },
            spots: { hang: 3, study: 1, sunbathe: 0.4, frisbee: 1.2, football: 1, cornhole: 1, hacky: 0.7, guitarCircle: 0.6, volleyball: 0.6, catchBall: 0.6, dateNight: 0.4, sunset: 0.4, meditation: 0.3, bootcamp: 0.3, chess: 0.2, treePlant: 0.2 },
            street: { smoke: 0.4, photo: 0.2, argue: 0.1, tiktok: 0.5, runClub: 0.4, carWash: 0.4, influencer: 0.3, bakeSale: 0.3, petition: 0.3, chalkArt: 0.3, acapella: 0.2, cleanup: 0.2, lostTourist: 0.2, phoneFight: 0.2 },
            doors: [D.HOUSE, D.APARTMENT]
        },
        night: {
            peds: 1.45, cars: 0.45, parked: 0.9, seats: 0.9,
            looks: { partier: 8, student: 2 },
            walkers: { walkGroup: 4, drunk: 3, walk: 1.5, toDoor: 2, fromDoor: 2 },
            spots: { beerPong: 4, party: 4, hang: 1.5, bonfire: 1.6, cornhole: 1, guitarCircle: 0.5, karaoke: 0.8, cards: 0.8, garageBand: 0.6, ghostStories: 0.5, ufo: 0.2 },
            street: { smoke: 3, drink: 3, vomit: 0.6, drunkSing: 1.6, selfie: 0.8, argue: 0.3, fratChant: 1, pizzaWait: 0.6, drunkPhil: 0.6, rideWait: 0.5, cypher: 0.4, breakupFight: 0.3, phoneFight: 0.2 },
            doors: [D.HOUSE, D.APARTMENT],
            music: true
        }
    },
    PARK: {
        name: 'Park',
        day: {
            peds: 1.2, cars: 0.4, parked: 0.45, seats: 0.8,
            looks: { athlete: 3, adult: 4, student: 3, older: 1 },
            walkers: { jogGroup: 3, jog: 2.5, walk: 3, dog: 1.5, walkGroup: 1 },
            spots: { picnic: 4, sunbathe: 3, sleepGrass: 1.5, hang: 2, frisbee: 3, soccer: 2.5, football: 1.5, yoga: 2, taichi: 1, guitarCircle: 1, volleyball: 1, birthday: 1, birdwatch: 0.8, meditation: 0.8, bootcamp: 0.8, sunset: 0.8, catchBall: 0.8, bookClub: 0.6, dateNight: 0.6, bocce: 0.6, metalDetector: 0.6, danceClass: 0.5, chess: 0.5, weddingPhotos: 0.4, kickboxing: 0.4, treePlant: 0.4, proposal: 0.2 },
            street: { stretch: 2, photo: 1, busker: 0.4, pigeons: 1, iceCream: 0.8, runClub: 0.8, painter: 0.6, cleanup: 0.5, marathonCheer: 0.3, mime: 0.3, magician: 0.3, influencer: 0.3, livingStatue: 0.2, lostTourist: 0.2 }
        },
        night: {
            peds: 0.08, cars: 0.25, parked: 0.05, seats: 0.05,
            looks: { adult: 1 },
            walkers: { walk: 1 },
            spots: { stargaze: 1, telescope: 0.8, ufo: 0.4, ghostStories: 0.3, dateNight: 0.3 },
            street: { phoneFight: 0.2 },
            patrol: 0.6
        }
    },
    UNIVERSITY: {
        name: 'University',
        day: {
            peds: 1.5, cars: 0.6, parked: 0.85, seats: 0.95,
            looks: { student: 12, adult: 1 },
            walkers: { walk: 4, toDoor: 4, fromDoor: 4, walkGroup: 2, toCar: 0.4, jog: 0.4 },
            spots: { study: 4, hang: 3, sunbathe: 0.8, picnic: 0.6, frisbee: 1.4, hacky: 1.4, guitarCircle: 1, volleyball: 0.6, bookClub: 0.4, meditation: 0.4, chess: 0.4, treePlant: 0.3, sunset: 0.3, dateNight: 0.3 },
            street: { flyers: 2.2, preacher: 0.9, protest: 0.5, photo: 0.8, busker: 0.4, campusTour: 1.2, gradPhotos: 0.8, petition: 0.8, bakeSale: 0.8, bloodDrive: 0.5, acapella: 0.5, tiktok: 0.5, chalkArt: 0.5, recruiter: 0.4, poetry: 0.4, influencer: 0.4, adoptPet: 0.4, canvasser: 0.3 },
            seatStudy: 0.6,
            doors: [D.CAMPUS, D.APARTMENT, D.FOOD, D.OTHER]
        },
        night: {
            peds: 0.45, cars: 0.35, parked: 0.35, seats: 0.2,
            looks: { student: 8, partier: 2 },
            walkers: { walk: 3, toDoor: 2, fromDoor: 3, toCar: 3, walkGroup: 1 },
            spots: { hang: 1, stargaze: 0.4, telescope: 0.4, ufo: 0.2 },
            street: { smoke: 0.4, drunkSing: 0.2, ghostHunt: 0.4, rideWait: 0.3, phoneFight: 0.2 },
            doors: [D.APARTMENT, D.CAMPUS]
        }
    },
    AIRPORT: {
        name: 'Airport',
        day: {
            peds: 0.3, cars: 0.5, parked: 0.5, seats: 0.3,
            looks: { adult: 3, worker: 2 },
            walkers: { walk: 2, toCar: 1, fromDoor: 1, toDoor: 1 },
            spots: {}, street: { planespot: 2, marshal: 1, lunch: 0.8, smoke: 0.5, smokeBreak: 0.6, surveyor: 0.3 },
            doors: [D.OTHER, D.SHOP]
        },
        night: {
            peds: 0.12, cars: 0.3, parked: 0.3, seats: 0.1,
            looks: { worker: 1 },
            walkers: { walk: 1, toCar: 1 },
            spots: {}, street: { smoke: 0.5 },
            doors: [D.OTHER]
        }
    },
    BARS: {
        name: 'Downtown Bars',
        day: {
            peds: 2.0, cars: 0.8, parked: 0.6, seats: 0.95,
            looks: { adult: 5, student: 3, worker: 2, older: 1 },
            walkers: { walk: 4, toDoor: 3, fromDoor: 3, walkGroup: 1.5 },
            spots: { hang: 1 },
            street: { busker: 2, flyers: 0.9, sweep: 1, protest: 0.3, photo: 0.4, smoke: 0.5, tourGroup: 0.8, sidewalkSale: 0.8, samples: 0.6, hotdog: 0.6, bucketDrum: 0.6, magician: 0.4, mime: 0.4, livingStatue: 0.4, painter: 0.4, petition: 0.3, canvasser: 0.3, influencer: 0.3, poetry: 0.2 },
            doors: [D.FOOD, D.SHOP, D.BAR]
        },
        night: {
            peds: 4.2, cars: 0.55, parked: 0.95, seats: 0.9,
            looks: { partier: 10, student: 2 },
            walkers: { walkGroup: 7, drunk: 4, walk: 2, toDoor: 4, fromDoor: 4, toCar: 2 },
            spots: { hang: 2 },
            street: { queue: 9, drink: 4, smoke: 4, vomit: 1.5, passedOut: 1, fight: 0.9, arrest: 0.4, busker: 1.2, foodCart: 1.6, selfie: 2, drunkSing: 1.6, argue: 0.6, pizzaWait: 1.4, bachelorette: 1.2, pubCrawl: 1.2, rideWait: 1.2, drunkPhil: 0.8, comedian: 0.6, streetDance: 0.6, breakupFight: 0.6, breakdance: 0.5, fortune: 0.5, cypher: 0.4, phoneFight: 0.4, ghostHunt: 0.3, bucketDrum: 0.3, magician: 0.3 },
            doors: [D.BAR, D.FOOD],
            music: true,
            arrests: true
        }
    },
    OLDER: {
        name: 'Older Residential',
        day: {
            peds: 0.75, cars: 0.55, parked: 0.6, seats: 0.7,
            looks: { older: 7, adult: 3 },
            walkers: { dog: 4, walk: 3, toDoor: 1.5, fromDoor: 1.5, walkGroup: 0.6 },
            spots: { yardwork: 4, hang: 2, garden: 3, hose: 2, taichi: 0.3, yardSale: 1, bookClub: 0.6, birdwatch: 0.6, birthday: 0.5, bocce: 0.4, chess: 0.3, metalDetector: 0.3 },
            street: { neighbors: 2.2, sweep: 0.6, gossip: 1.2, crossingGuard: 0.6, leafBlower: 0.6, movingDay: 0.5, pigeons: 0.4, openHouse: 0.4, canvasser: 0.3 },
            doors: [D.HOUSE]
        },
        night: {
            peds: 0.12, cars: 0.18, parked: 0.85, seats: 0.05,
            looks: { older: 3, adult: 2 },
            walkers: { walk: 2, dog: 1, toDoor: 2 },
            spots: {}, street: { smoke: 0.3 },
            doors: [D.HOUSE]
        }
    },
    COMMERCIAL: {
        name: 'Commercial',
        day: {
            peds: 0.9, cars: 1.0, parked: 0.7, seats: 0.8,
            looks: { shopper: 6, adult: 3, worker: 2, student: 1 },
            walkers: { toDoor: 4, fromDoor: 4, toCar: 3, walk: 1.5 },
            spots: {}, street: { cartPush: 3, bell: 1, signSpin: 1.2, flyers: 0.5, argue: 0.4, smoke: 0.4, sidewalkSale: 1, mascot: 1, samples: 0.8, hotdog: 0.6, smokeBreak: 0.6, roadCrew: 0.6, adoptPet: 0.4, bloodDrive: 0.3, influencer: 0.2, lostTourist: 0.2 },
            doors: [D.SHOP, D.FOOD, D.OTHER],
            driveThru: 1
        },
        night: {
            peds: 0.55, cars: 0.75, parked: 0.45, seats: 0.5,
            looks: { shopper: 4, adult: 3, worker: 2, student: 2 },
            walkers: { toDoor: 3, fromDoor: 3, toCar: 3, walk: 1 },
            spots: {}, street: { smoke: 0.4, cartPush: 1.5, argue: 0.3, rideWait: 0.3, phoneFight: 0.2 },
            doors: [D.SHOP, D.FOOD],
            driveThru: 0.8
        }
    },
    WOOSTER: {
        name: 'E Wooster',
        day: {
            peds: 0.45, cars: 0.85, parked: 0.5, seats: 0.4,
            looks: { student: 8, adult: 2 },
            // Mostly people on their way to campus (heading east)
            walkers: { headEast: 4, walk: 2, toDoor: 1, fromDoor: 1 },
            spots: {}, street: { flyers: 1, busker: 0.6, signSpin: 0.3, carWash: 0.6, roadCrew: 0.6, petition: 0.5, canvasser: 0.4, tiktok: 0.4, bakeSale: 0.4, runClub: 0.4, lostTourist: 0.2 },
            doors: [D.FOOD, D.SHOP, D.APARTMENT]
        },
        night: {
            peds: 2.2, cars: 0.7, parked: 0.9, seats: 0.6,
            looks: { partier: 9, student: 2 },
            // Streams of people walking west towards the bars
            walkers: { headWest: 8, walkGroup: 2, drunk: 1.5, toDoor: 1, fromDoor: 1 },
            spots: {},
            street: { smoke: 1, drink: 1, drunkSing: 2, selfie: 1, fratChant: 0.8, pizzaWait: 0.6, rideWait: 0.6, breakupFight: 0.4, drunkPhil: 0.4, cypher: 0.3 },
            doors: [D.FOOD, D.SHOP, D.BAR],
            music: true
        }
    },
    WOOSTER_COMMERCIAL: {
        name: 'E Wooster Commercial',
        day: {
            peds: 0.7, cars: 0.9, parked: 0.6, seats: 0.7,
            looks: { shopper: 4, student: 4, adult: 2 },
            walkers: { toDoor: 3, fromDoor: 3, toCar: 2, walk: 1.5, headEast: 1 },
            spots: {}, street: { signSpin: 1.5, cartPush: 1, flyers: 0.4, mascot: 0.6, samples: 0.5, sidewalkSale: 0.5, carWash: 0.5, smokeBreak: 0.4, roadCrew: 0.4 },
            doors: [D.SHOP, D.FOOD, D.OTHER],
            driveThru: 1
        },
        night: {
            peds: 0.6, cars: 0.7, parked: 0.45, seats: 0.5,
            looks: { student: 4, partier: 3, shopper: 2 },
            walkers: { toDoor: 3, fromDoor: 3, toCar: 2, headWest: 2 },
            spots: {}, street: { smoke: 0.6, drunkSing: 0.6, pizzaWait: 0.4, rideWait: 0.4 },
            doors: [D.SHOP, D.FOOD],
            driveThru: 0.8
        }
    },
    SUBURB: {
        // the newer subdivisions out west (Stone Ridge, the courts off Wintergarden) and south-east
        name: 'Suburbs',
        day: {
            peds: 0.6, cars: 0.6, parked: 0.45, seats: 0.6,
            looks: { adult: 6, older: 2, athlete: 2, student: 1 },
            walkers: { dog: 4, jog: 3, walk: 2, jogGroup: 1, toDoor: 1, fromDoor: 1, toCar: 1 },
            spots: { yardwork: 4, hang: 1.5, picnic: 0.5, hoop: 2.5, grill: 2, garden: 2, hose: 2, cornhole: 1, yardSale: 1.4, birthday: 1, catchBall: 0.8, tailgate: 0.4, metalDetector: 0.3, volleyball: 0.3 },
            street: { neighbors: 2, stretch: 1.4, lemonade: 1.2, movingDay: 0.8, leafBlower: 0.8, crossingGuard: 0.6, openHouse: 0.6, gossip: 0.6, runClub: 0.5, canvasser: 0.3 },
            doors: [D.HOUSE]
        },
        night: {
            peds: 0.08, cars: 0.2, parked: 0.9, seats: 0.05,
            looks: { adult: 3, older: 1 },
            walkers: { dog: 2, walk: 1, toDoor: 2 },
            spots: { garageBand: 0.5, telescope: 0.3 }, street: { smoke: 0.2 },
            doors: [D.HOUSE]
        }
    },
    TRAILER: {
        // the manufactured-home parks: Park View off N Main, Gypsy Lane Estates off S Main
        name: 'Mobile Home Park',
        day: {
            peds: 0.8, cars: 0.5, parked: 0.75, seats: 0.9,
            looks: { adult: 5, older: 3, worker: 2 },
            walkers: { walk: 3, dog: 3, toDoor: 2, fromDoor: 2, toCar: 1 },
            spots: { hang: 4, yardwork: 2, horseshoes: 2.5, grill: 2, cornhole: 1, yardSale: 1, tailgate: 0.8 },
            street: { smoke: 2, drink: 1.5, argue: 0.6, neighbors: 1, gossip: 0.6, movingDay: 0.4, phoneFight: 0.3 },
            doors: [D.HOUSE],
            sitOut: true
        },
        night: {
            peds: 0.45, cars: 0.25, parked: 0.95, seats: 0.6,
            looks: { adult: 5, older: 1, worker: 1 },
            walkers: { walk: 2, drunk: 1, toDoor: 2, dog: 1 },
            spots: { hang: 3, party: 1, bonfire: 2.5, cards: 1, karaoke: 0.6, ufo: 0.4, ghostStories: 0.4 },
            street: { smoke: 3, drink: 3, fight: 0.2, argue: 1, breakupFight: 0.5, phoneFight: 0.4, drunkPhil: 0.4 },
            doors: [D.HOUSE],
            music: true,
            sitOut: true
        }
    },
    INDUSTRIAL: {
        // the factories and warehouses: N Main / Industrial Pkwy, by the airport, east of I-75
        name: 'Industrial',
        day: {
            peds: 0.25, cars: 0.8, parked: 0.8, seats: 0.3,
            looks: { worker: 8, adult: 1 },
            walkers: { toCar: 3, fromDoor: 3, toDoor: 3, walk: 1 },
            spots: {},
            street: { smoke: 2, lunch: 3, boxes: 3, sweep: 0.8, smokeBreak: 2, roadCrew: 1, surveyor: 0.5, strike: 0.4 },
            doors: [D.OTHER]
        },
        night: {
            peds: 0.05, cars: 0.25, parked: 0.25, seats: 0.05,
            looks: { worker: 1 },
            walkers: { toCar: 1, fromDoor: 1 },
            spots: {}, street: { smoke: 0.5, boxes: 0.5, smokeBreak: 0.6 },
            doors: [D.OTHER],
            patrol: 0.3
        }
    },
    OUTSKIRTS: {
        name: 'Outskirts',
        day: {
            peds: 0.45, cars: 0.7, parked: 0.5, seats: 0.5,
            looks: { adult: 5, older: 2, student: 1, athlete: 1 },
            walkers: { walk: 4, dog: 1, jog: 1, toDoor: 1, fromDoor: 1 },
            spots: { hang: 2, yardwork: 1, horseshoes: 0.7, garden: 1, hoop: 0.5, metalDetector: 0.4, birdwatch: 0.4, catchBall: 0.3, tailgate: 0.3 },
            street: { neighbors: 0.5, farmStand: 1 },
            doors: [D.HOUSE, D.SHOP]
        },
        night: {
            peds: 0.12, cars: 0.3, parked: 0.6, seats: 0.1,
            looks: { adult: 3, student: 1 },
            walkers: { walk: 2, toDoor: 1 },
            spots: { bonfire: 0.4, ufo: 0.8, telescope: 0.5 }, street: {},
            doors: [D.HOUSE]
        }
    },
    // the middle of any other Ohio town (towns.js): the shops, the square, the court house; its bars are a region of their own
    DOWNTOWN: {
        name: 'Downtown',
        day: {
            peds: 1.9, cars: 0.9, parked: 0.7, seats: 0.9,
            looks: { adult: 6, shopper: 3, older: 2, worker: 2, student: 1 },
            walkers: { walk: 4, toDoor: 4, fromDoor: 4, walkGroup: 1.5, toCar: 1.5, dog: 0.5 },
            spots: { hang: 1, chess: 0.6 },
            street: { busker: 1, sidewalkSale: 1, painter: 0.4, tourGroup: 0.4, petition: 0.4, pigeons: 0.5, lunch: 0.5, samples: 0.5, hotdog: 0.8, sweep: 0.6, lostTourist: 0.4, gossip: 0.6, photo: 0.4 },
            doors: [D.SHOP, D.FOOD, D.OTHER]
        },
        night: {
            peds: 1.1, cars: 0.5, parked: 0.6, seats: 0.6,
            looks: { adult: 5, partier: 3, student: 2 },
            walkers: { walkGroup: 4, walk: 3, toDoor: 2, fromDoor: 2, toCar: 2 },
            spots: { hang: 1 },
            street: { busker: 0.8, smoke: 1, foodCart: 0.8, rideWait: 0.5, selfie: 0.5, photo: 0.2 },
            doors: [D.FOOD, D.BAR]
        }
    }
};

// [type, minX, minZ, maxX, maxZ] in world metres. Edges: Church St -1975, Main St -1830,
// Prospect St -1680, Thurstin Ave -1213, Mercer Rd -80, I-75 ~1050; Poe Rd -1850, Clay St -1000,
// Wooster St -625, Washington St -310, Napoleon Rd 640, Gypsy Lane 1400.
const BOXES = [
    // downtown: Main St from Clay to Washington, Church St to Prospect (the bars, shops and the lots behind them)
    ['BARS', -1975, -1000, -1680, -310],
    // E Wooster from downtown past campus, then the strip out to the I-75 interchange and Woodland Mall
    ['WOOSTER', -1680, -665, -80, -575],
    ['WOOSTER_COMMERCIAL', -80, -720, 1000, -470],
    ['COMMERCIAL', 1000, -1350, 2300, -450],
    // BGSU: Thurstin to Mercer, Wooster to Poe, and the stadium / ice arena side east of Mercer
    ['UNIVERSITY', -1213, -1850, -80, -665],
    ['UNIVERSITY', -80, -1850, 650, -720],
    // student rentals: Merry / Frazee / Summit north of downtown, the apartments south of Wooster and Napoleon
    ['STUDENT', -1975, -1850, -1213, -1000],
    ['STUDENT', -1680, -1000, -1213, -665],
    ['STUDENT', -1680, -575, -80, 640],
    ['STUDENT', -1975, -310, -1680, 640],
    ['STUDENT', -80, -470, 1000, 30],
    ['STUDENT', -1650, 640, -500, 1400],
    ['STUDENT', -2320, -2350, -2060, -1850],
    ['PARK', -80, 30, 1000, 640],
    ['SUBURB', -500, 640, 1100, 1400],
    // west side: City Park (Conneaut Ave) in the old neighbourhoods west of Main, the newer subdivisions beyond Haskins
    ['PARK', -2990, -1660, -2280, -1120],
    ['OLDER', -2990, -1850, -1975, -1660],
    ['OLDER', -2280, -1660, -1975, -1120],
    ['OLDER', -2990, -1120, -1975, 640],
    ['OLDER', -2990, 640, -2160, 1330],
    ['SUBURB', -4800, -2600, -2990, 1450],
    // south Main St: Kroger, the Gypsy Lane shops; Gypsy Lane Estates behind them
    ['COMMERCIAL', -2160, 640, -1650, 2200],
    ['TRAILER', -2720, 1330, -2250, 2200],
    // north: N Main's shops, Park View mobile homes, the industrial parks, Wood County Regional Airport
    ['COMMERCIAL', -2060, -3450, -1720, -1850],
    ['TRAILER', -1720, -2720, -1250, -1850],
    ['INDUSTRIAL', -1720, -3000, -1250, -2720],
    ['INDUSTRIAL', -2990, -3450, -2060, -2650],
    ['INDUSTRIAL', -1250, -2300, -1000, -1850],
    ['AIRPORT', -1000, -2700, 800, -1850],
    ['INDUSTRIAL', 1000, -1850, 2300, -1350]
];

export const DISTRICT_TYPES = Object.freeze(Object.fromEntries(Object.keys(TYPES).map((k) => [k, k])));

/** District boxes in world metres: { type, def, minX, minZ, maxX, maxZ } */
export const DISTRICTS = BOXES.map(([type, minX, minZ, maxX, maxZ]) => ({ type, def: TYPES[type], minX, minZ, maxX, maxZ }));

const OUTSKIRTS = { type: 'OUTSKIRTS', def: TYPES.OUTSKIRTS, minX: -Infinity, minZ: -Infinity, maxX: Infinity, maxZ: Infinity };

/** The day / night tables of a district type. */
export const districtDef = (type) => TYPES[type];

let _towns = null;
/** Where the rest of Ohio's towns and their regions come from (towns.js): (x, z) => { type, def, town, region, ... } or null. */
export function setTownRegions(fn) { _towns = fn; }

export function districtAt(x, z) {
    for (let i = 0; i < DISTRICTS.length; i++) {
        const d = DISTRICTS[i];
        if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) return d;
    }
    return (_towns && _towns(x, z)) || OUTSKIRTS;
}

function smooth(e0, e1, x) {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
}

/** 0 through the day, 1 from 9 pm to 4 am, ramping over dusk (6-9 pm) and dawn (4-7 am). */
export function nightFactor(hours) {
    const h = ((hours % 24) + 24) % 24;
    if (h >= 12) return smooth(18, 21, h);
    return 1 - smooth(4, 7, h);
}

const NUMERIC = ['peds', 'cars', 'parked', 'seats', 'patrol', 'driveThru', 'seatStudy'];

/**
 * The district's numbers for this time of night (numbers blend; for the tables, `night` is the
 * chance the night table applies, see pickTable).
 */
export function districtProfile(district, night) {
    const def = (district && district.def) || TYPES.OUTSKIRTS;
    const out = {};
    for (const k of NUMERIC) out[k] = (def.day[k] || 0) * (1 - night) + (def.night[k] || 0) * night;
    return out;
}

/** The day or the night table of a district, chosen at random in proportion to `night`. */
export function pickTable(district, night, rand = Math.random) {
    const def = (district && district.def) || TYPES.OUTSKIRTS;
    return rand() < night ? def.night : def.day;
}

/** A key of a { key: weight } table, or null when it's empty. */
export function pickWeighted(table, rand = Math.random) {
    if (!table) return null;
    let total = 0;
    for (const k in table) total += table[k];
    if (total <= 0) return null;
    let r = rand() * total;
    for (const k in table) {
        r -= table[k];
        if (r <= 0) return k;
    }
    return null;
}
