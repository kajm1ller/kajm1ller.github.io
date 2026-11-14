/**
 * Everything on Walmart's shelves (walmart.js): ~2000 products in the departments of the store's floor plan
 * (references/WalmartInteriorReference.png), made the same every time from product lines below. No three.js / DOM.
 *
 * A product: { id, name, dept, price, shape, size: [w, h, d] (m), color, accent, food? }
 *   shape  how it sits on a shelf (walmartBuild.js draws one instanced mesh per shape): box, tallbox, flatbox, can,
 *          bottle, jug, jar, bag, tube, carton, blister, tray, loaf, produce, folded, hanging, shoebox, bigbox, tire,
 *          bucket, case, pot, ball, roll, pack
 *   food   for what you can eat / drink: a drugs.js DRUGS entry made from it (WM_FOODS): { method, shape, doses, heal }
 *          or an alcohol { method, alcohol, liquid }
 * Departments (DEPTS) name the fixture they're shown on: gondola (shelves both sides), wall, cooler (glass doors),
 * freezer, produce (tables), counter (deli / bakery / pharmacy), rack (clothes), tires, pallet.
 */

// ---- the departments, in the floor plan's names (walmartLayout.js places them)
export const DEPTS = {
    produce: { name: 'Fresh Produce', fixture: 'produce', aisle: 'Produce' },
    bakery: { name: 'Bakery', fixture: 'gondola', aisle: 'Bakery' },
    deli: { name: 'Deli', fixture: 'cooler', aisle: 'Deli' },
    meat: { name: 'Meat & Seafood', fixture: 'cooler', aisle: 'Meat' },
    dairy: { name: 'Dairy', fixture: 'cooler', aisle: 'Dairy' },
    frozen: { name: 'Frozen', fixture: 'freezer', aisle: 'Frozen' },
    alcohol: { name: 'Alcohol', fixture: 'gondola', aisle: 'Beer & Wine' },
    cleaning: { name: 'Cleaning', fixture: 'gondola', aisle: 'Cleaning' },
    paper: { name: 'Household Paper', fixture: 'gondola', aisle: 'Paper' },
    snacks: { name: 'Snacks & Bev', fixture: 'gondola', aisle: 'Snacks' },
    grocery: { name: 'Grocery', fixture: 'gondola', aisle: 'Grocery' },
    health: { name: 'Health', fixture: 'gondola', aisle: 'Health' },
    personal: { name: 'Personal Care', fixture: 'gondola', aisle: 'Personal Care' },
    beauty: { name: 'Beauty', fixture: 'gondola', aisle: 'Beauty' },
    clearance: { name: 'Clearance', fixture: 'gondola', aisle: 'Clearance' },
    garden: { name: 'Garden', fixture: 'pallet', aisle: 'Garden' },
    auto: { name: 'Auto', fixture: 'gondola', aisle: 'Auto' },
    hardware: { name: 'Hardware', fixture: 'gondola', aisle: 'Hardware' },
    paint: { name: 'Paint', fixture: 'gondola', aisle: 'Paint' },
    home: { name: 'Home', fixture: 'gondola', aisle: 'Home Decor' },
    furniture: { name: 'Furniture', fixture: 'pallet', aisle: 'Furniture' },
    laundry: { name: 'Laundry', fixture: 'gondola', aisle: 'Laundry' },
    bedding: { name: 'Bedding', fixture: 'gondola', aisle: 'Bedding' },
    kitchen: { name: 'Kitchen', fixture: 'gondola', aisle: 'Kitchen' },
    bath: { name: 'Bath & Shower', fixture: 'gondola', aisle: 'Bath' },
    books: { name: 'Books', fixture: 'gondola', aisle: 'Books' },
    party: { name: 'Party Supplies', fixture: 'gondola', aisle: 'Party' },
    seasonal: { name: 'Seasonal', fixture: 'gondola', aisle: 'Seasonal' },
    sports: { name: 'Sports', fixture: 'gondola', aisle: 'Sports' },
    toys: { name: 'Toys', fixture: 'gondola', aisle: 'Toys' },
    electronics: { name: 'Electronics', fixture: 'gondola', aisle: 'Electronics' },
    office: { name: 'Office Supplies', fixture: 'gondola', aisle: 'Office' },
    crafts: { name: 'Arts & Crafts', fixture: 'gondola', aisle: 'Crafts' },
    pets: { name: 'Pets', fixture: 'gondola', aisle: 'Pets' },
    boys: { name: 'Boys', fixture: 'rack', aisle: 'Boys' },
    girls: { name: 'Girls', fixture: 'rack', aisle: 'Girls' },
    baby: { name: 'Baby', fixture: 'gondola', aisle: 'Baby' },
    shoes: { name: 'Shoes', fixture: 'gondola', aisle: 'Shoes' },
    mens: { name: 'Mens', fixture: 'rack', aisle: 'Mens' },
    womens: { name: 'Womens', fixture: 'rack', aisle: 'Womens' },
    jewelry: { name: 'Jewelry', fixture: 'counter', aisle: 'Jewelry' },
    intimates: { name: 'Intimates', fixture: 'rack', aisle: 'Intimates' },
};

// ---- package sizes (m): w across the shelf, h up, d back into it
const SZ = {
    can: [0.08, 0.12, 0.08], smallcan: [0.07, 0.09, 0.07], bigcan: [0.1, 0.16, 0.1], bottle: [0.08, 0.26, 0.08],
    smallbottle: [0.06, 0.18, 0.06], jug: [0.16, 0.28, 0.16], halfjug: [0.12, 0.24, 0.12], jar: [0.09, 0.13, 0.09],
    box: [0.2, 0.28, 0.07], cereal: [0.2, 0.3, 0.07], smallbox: [0.13, 0.16, 0.05], flatbox: [0.25, 0.06, 0.2],
    tallbox: [0.12, 0.3, 0.12], bag: [0.2, 0.28, 0.08], bigbag: [0.36, 0.5, 0.16], tube: [0.05, 0.18, 0.04],
    carton: [0.09, 0.24, 0.09], egg: [0.3, 0.07, 0.11], blister: [0.14, 0.22, 0.03], tray: [0.24, 0.05, 0.18],
    loaf: [0.13, 0.12, 0.28], produce: [0.3, 0.12, 0.35], folded: [0.3, 0.05, 0.3], hanging: [0.45, 0.75, 0.06],
    shoebox: [0.2, 0.12, 0.33], bigbox: [0.6, 0.45, 0.35], tvbox: [1.0, 0.65, 0.14], tire: [0.65, 0.65, 0.22],
    bucket: [0.3, 0.38, 0.3], case: [0.4, 0.13, 0.27], pot: [0.22, 0.22, 0.22], ball: [0.23, 0.23, 0.23],
    roll: [0.3, 0.28, 0.2], pack: [0.25, 0.2, 0.15], pint: [0.1, 0.11, 0.1], gallon: [0.17, 0.27, 0.17],
    furniture: [1.2, 0.9, 0.6], quart: [0.12, 0.18, 0.12], paintcan: [0.17, 0.19, 0.17],
};

// palettes picked from by the variant
const PAL = {
    warm: [0xd32f2f, 0xf57c00, 0xfbc02d, 0xc2185b, 0x8d6e63], cool: [0x1976d2, 0x0097a7, 0x388e3c, 0x5e35b1, 0x455a64],
    gv: [0x1565c0, 0x0d47a1, 0x1e88e5], bright: [0xe53935, 0x8e24aa, 0x3949ab, 0x00897b, 0xfdd835, 0xfb8c00, 0x43a047],
    pastel: [0xf8bbd0, 0xb3e5fc, 0xc8e6c9, 0xfff9c4, 0xd1c4e9, 0xffccbc], earth: [0x6d4c41, 0x8d6e63, 0x558b2f, 0x9e9d24, 0xa1887f],
    mono: [0x212121, 0x616161, 0x9e9e9e, 0xeeeeee, 0x37474f], metal: [0x90a4ae, 0x78909c, 0xb0bec5, 0x546e7a],
    white: [0xf5f5f5, 0xeceff1, 0xfafafa], fabric: [0x283593, 0xad1457, 0x2e7d32, 0x6a1b9a, 0x37474f, 0xef6c00, 0xc62828, 0x00838f, 0xf9a825, 0x4e342e],
    produce: [0xc62828, 0x2e7d32, 0xf9a825, 0xef6c00, 0x6a1b9a, 0x7cb342, 0xfdd835, 0x8d6e63],
};

/**
 * A product line: [base name, price, shape, size key, palette, variants, sizes?, brands?, food?]
 *   variants / sizes / brands are lists crossed with each other (name parts and a price factor each: 'name' or ['name', k])
 *   food: { m: method ('food' | 'can' | 'bottle' | 'shot'), s: shape, d: doses, h: heal } or { m, alcohol, liquid }
 */
const L = (base, price, shape, size, pal, variants = [''], sizes = [''], brands = [''], food = null) => ({ base, price, shape, size, pal, variants, sizes, brands, food });
const F = (s, d, h, m = 'food') => ({ m, s, d, h });

const GV = ['Great Value'], MS = ['Marketside'], FG = ['Freshness Guaranteed'], EQ = ['Equate'], MAIN = ['Mainstays'];

const LINES = {
    produce: [
        L('Apples', 3.97, 'produce', 'produce', 'produce', ['Gala', 'Fuji', 'Honeycrisp', 'Granny Smith', 'Red Delicious', 'Pink Lady'], ['3 lb Bag', 'Each'], [''], F('bag', 4, 8)),
        L('Bananas', 0.58, 'produce', 'produce', [0xfdd835], ['', 'Organic'], ['Bunch', 'Each'], [''], F('bar', 2, 6)),
        L('Oranges', 4.48, 'produce', 'produce', [0xef6c00], ['Navel', 'Cara Cara', 'Mandarin'], ['4 lb Bag', 'Each'], [''], F('bag', 3, 7)),
        L('Grapes', 3.98, 'produce', 'produce', [0x6a1b9a, 0x7cb342, 0xc62828], ['Red Seedless', 'Green Seedless', 'Black Seedless', 'Cotton Candy'], ['2 lb'], [''], F('bag', 5, 5)),
        L('Berries', 3.48, 'produce', 'produce', [0xc62828, 0x283593, 0x4a148c], ['Strawberries', 'Blueberries', 'Raspberries', 'Blackberries'], ['1 lb', '6 oz'], [''], F('pint', 4, 5)),
        L('Lettuce', 1.98, 'produce', 'produce', [0x7cb342, 0x558b2f], ['Iceberg', 'Romaine Hearts', 'Spring Mix', 'Baby Spinach', 'Kale', 'Shredded'], [''], MS, F('bag', 3, 3)),
        L('Tomatoes', 2.47, 'produce', 'produce', [0xc62828], ['Roma', 'On the Vine', 'Grape', 'Cherry', 'Beefsteak'], [''], [''], F('bag', 3, 4)),
        L('Potatoes', 3.84, 'produce', 'produce', [0x8d6e63, 0xc62828, 0xf9a825], ['Russet', 'Red', 'Yellow', 'Sweet'], ['5 lb Bag', 'Each'], [''], F('bag', 2, 5)),
        L('Onions', 2.97, 'produce', 'produce', [0xf9a825, 0x6a1b9a, 0xf5f5f5], ['Yellow', 'Red', 'White', 'Sweet'], ['3 lb Bag', 'Each'], [''], F('bag', 2, 2)),
        L('Peppers', 0.98, 'produce', 'produce', [0xc62828, 0x2e7d32, 0xf9a825, 0xef6c00], ['Red Bell', 'Green Bell', 'Yellow Bell', 'Jalapeño', 'Poblano'], ['Each'], [''], F('bar', 2, 3)),
        L('~Vegetables', 1.48, 'produce', 'produce', 'produce', ['Broccoli Crowns', 'Carrots', 'Celery', 'Cucumbers', 'Zucchini', 'Avocados', 'Corn on the Cob', 'Asparagus', 'Mushrooms', 'Green Beans', 'Cauliflower', 'Garlic'], [''], [''], F('bag', 3, 4)),
        L('~Fruit', 2.48, 'produce', 'produce', 'produce', ['Pineapple', 'Mango', 'Watermelon', 'Cantaloupe', 'Kiwi', 'Lemons', 'Limes', 'Peaches', 'Pears', 'Plums'], [''], [''], F('bag', 3, 6)),
        L('~Cut Fruit', 4.98, 'tray', 'tray', 'produce', ['Fruit Medley', 'Pineapple Chunks', 'Watermelon Spears', 'Mango Chunks', 'Grapes & Cheese'], [''], MS, F('pint', 4, 8)),
        L('Salad Kit', 3.48, 'bag', 'bag', [0x7cb342, 0x2e7d32], ['Caesar', 'Southwest', 'Asian Chopped', 'Bacon Ranch', 'Sweet Kale'], [''], MS, F('bag', 3, 6)),
    ],
    bakery: [
        L('Bread', 1.42, 'loaf', 'loaf', 'earth', ['White', 'Wheat', 'Honey Wheat', '12 Grain', 'Sourdough', 'Italian', 'French', 'Rye'], [''], FG, F('bag', 6, 5)),
        L('Buns', 1.16, 'bag', 'bag', 'earth', ['Hamburger', 'Hot Dog', 'Brioche', 'Pretzel'], ['8 ct'], FG, F('bag', 4, 5)),
        L('Donuts', 4.98, 'flatbox', 'flatbox', 'warm', ['Glazed', 'Chocolate Iced', 'Powdered', 'Jelly Filled', 'Assorted'], ['12 ct', '6 ct'], FG, F('bag', 6, 7)),
        L('Muffins', 4.48, 'flatbox', 'flatbox', 'warm', ['Blueberry', 'Chocolate Chip', 'Banana Nut', 'Lemon Poppyseed'], ['6 ct'], FG, F('bag', 4, 7)),
        L('Cookies', 3.98, 'tray', 'tray', 'warm', ['Chocolate Chunk', 'Sugar', 'Oatmeal Raisin', 'Frosted Sugar', 'Peanut Butter'], ['12 ct'], FG, F('bar', 6, 4)),
        L('Cake', 14.98, 'flatbox', 'flatbox', 'pastel', ['Chocolate', 'Vanilla', 'Strawberry', 'Marble', 'Tres Leches', 'Carrot'], ['1/4 Sheet', '8 in Round'], FG, F('slice', 8, 9)),
        L('Pie', 6.98, 'flatbox', 'flatbox', 'warm', ['Apple', 'Pumpkin', 'Cherry', 'Pecan', 'Lemon Meringue'], ['8 in'], MS, F('slice', 6, 9)),
        L('Bagels', 2.98, 'bag', 'bag', 'earth', ['Plain', 'Everything', 'Cinnamon Raisin', 'Blueberry'], ['6 ct'], FG, F('bag', 6, 5)),
    ],
    deli: [
        L('~Sliced Deli Meat', 5.98, 'tray', 'tray', 'warm', ['Honey Ham', 'Oven Roasted Turkey', 'Smoked Turkey', 'Roast Beef', 'Bologna', 'Salami', 'Pepperoni'], ['1 lb', '9 oz'], GV, F('bag', 5, 7)),
        L('Sliced Cheese', 3.98, 'tray', 'tray', [0xf9a825, 0xfff59d, 0xef6c00], ['Cheddar', 'Swiss', 'Pepper Jack', 'Provolone', 'American', 'Colby Jack'], ['8 oz'], GV, F('bar', 4, 5)),
        L('Rotisserie Chicken', 6.97, 'tray', 'tray', [0xa1887f], ['Traditional', 'Lemon Pepper', 'Barbecue'], [''], MS, F('bag', 6, 14)),
        L('~Ready Meal', 6.48, 'tray', 'tray', 'warm', ['Mac & Cheese', 'Chicken Alfredo', 'Meatloaf & Potatoes', 'Fried Chicken Box', 'Potato Wedges', 'Chicken Tenders', 'Orange Chicken'], [''], MS, F('bag', 4, 16)),
        L('Sandwich', 4.48, 'tray', 'tray', 'earth', ['Turkey Club', 'Italian Sub', 'Chicken Salad', 'Ham & Swiss', 'BLT', 'Egg Salad'], [''], MS, F('burger', 3, 12)),
        L('~Dip', 3.48, 'pint', 'pint', 'pastel', ['Spinach Artichoke', 'Buffalo Chicken', 'Guacamole', 'Salsa', 'Hummus', 'Queso'], [''], MS, F('pint', 4, 5)),
        L('Pizza', 7.98, 'flatbox', 'flatbox', [0xc62828], ['Pepperoni', 'Cheese', 'Supreme', 'Meat Lovers'], ['16 in'], MS, F('pizzabox', 8, 15)),
    ],
    meat: [
        L('^Turkey', 4.98, 'tray', 'tray', [0xffccbc], ['Ground', 'Breast', 'Burgers', 'Meatballs', 'Kielbasa'], [''], ['Jennie-O', 'Butterball'], F('bag', 4, 10)),
        L('Ground Beef', 5.47, 'tray', 'tray', [0xc62828], ['80/20', '85/15', '90/10', '93/7'], ['1 lb', '3 lb'], [''], F('bag', 4, 10)),
        L('Steak', 9.97, 'tray', 'tray', [0xb71c1c], ['Ribeye', 'New York Strip', 'Sirloin', 'T-Bone', 'Flank', 'Chuck'], [''], [''], F('bag', 3, 14)),
        L('^Chicken', 6.47, 'tray', 'tray', [0xffab91], ['Breasts', 'Thighs', 'Drumsticks', 'Wings', 'Tenderloins', 'Whole'], ['Family Pack', '1 lb'], FG, F('bag', 4, 12)),
        L('^Pork', 4.97, 'tray', 'tray', [0xf48fb1], ['Chops', 'Tenderloin', 'Ribs', 'Shoulder', 'Ground'], [''], [''], F('bag', 4, 11)),
        L('Bacon', 5.98, 'tray', 'tray', [0xd84315], ['Thick Cut', 'Hickory Smoked', 'Maple', 'Turkey'], ['16 oz'], GV, F('bag', 4, 8)),
        L('Sausage', 3.98, 'tray', 'tray', [0xa1887f], ['Breakfast Links', 'Italian', 'Bratwurst', 'Smoked', 'Chorizo'], [''], GV, F('bag', 4, 8)),
        L('Hot Dogs', 2.48, 'tray', 'tray', [0xe53935], ['Beef', 'Classic', 'Jumbo'], ['8 ct'], GV, F('bag', 4, 6)),
        L('~Seafood', 7.98, 'tray', 'tray', [0xff8a65, 0xeceff1, 0x90a4ae], ['Salmon Fillets', 'Tilapia', 'Shrimp', 'Cod', 'Catfish', 'Crab Legs'], [''], [''], F('bag', 4, 12)),
    ],
    dairy: [
        L('~Dairy Snack', 1.98, 'pint', 'pint', 'pastel', ['Cottage Cheese', 'Chocolate Pudding Cups', 'Vanilla Pudding Cups', 'Gelatin Cups', 'French Onion Dip', 'Whipped Topping', 'Cream Cheese', 'Kefir'], [''], GV, F('pint', 3, 4)),
        L('Milk', 3.38, 'jug', 'gallon', [0xf5f5f5], ['Whole', '2%', '1%', 'Fat Free', 'Chocolate'], ['Gallon', 'Half Gallon'], GV, F('drinkcup', 6, 6)),
        L('Almond Milk', 2.98, 'carton', 'carton', [0x8d6e63], ['Original', 'Unsweetened', 'Vanilla', 'Oat Milk', 'Soy Milk'], [''], GV, F('drinkcup', 5, 4)),
        L('Eggs', 2.97, 'flatbox', 'egg', [0xfff8e1], ['Large White', 'Large Brown', 'Cage Free', 'Jumbo'], ['12 ct', '18 ct'], GV, F('bag', 6, 5)),
        L('~Cheese', 2.48, 'tray', 'tray', [0xf9a825, 0xfff59d], ['Shredded Cheddar', 'Shredded Mozzarella', 'Mexican Blend', 'Block Cheddar', 'String Cheese', 'Parmesan'], ['8 oz'], GV, F('bar', 4, 5)),
        L('Yogurt', 0.58, 'pint', 'pint', 'pastel', ['Strawberry', 'Vanilla', 'Blueberry', 'Peach', 'Greek Plain', 'Greek Honey'], [''], GV, F('pint', 2, 4)),
        L('Butter', 4.18, 'box', 'smallbox', [0xfff59d], ['Salted', 'Unsalted', 'Spread'], ['1 lb'], GV, F('bar', 4, 3)),
        L('Cream', 2.48, 'carton', 'carton', [0xf5f5f5], ['Heavy Whipping', 'Half & Half', 'Sour', 'Coffee Creamer French Vanilla', 'Coffee Creamer Hazelnut'], [''], GV, F('drinkcup', 4, 3)),
        L('Orange Juice', 3.68, 'jug', 'halfjug', [0xef6c00], ['No Pulp', 'Some Pulp', 'Calcium', 'Lemonade', 'Fruit Punch'], ['52 oz'], GV, F('drinkcup', 5, 5)),
        L('Biscuit Dough', 1.48, 'can', 'can', [0x1565c0], ['Buttermilk', 'Flaky Layers', 'Crescent Rolls', 'Cinnamon Rolls'], [''], GV, F('bag', 4, 6)),
    ],
    frozen: [
        L('~Frozen Dessert', 3.98, 'box', 'box', 'pastel', ['Cheesecake', 'Cream Pie', 'Ice Cream Cake', 'Sorbet', 'Gelato', 'Mochi', 'Fruit Bars Mango'], [''], GV, F('slice', 4, 5)),
        L('~Frozen Seafood', 5.48, 'box', 'box', 'cool', ['Fish Sticks', 'Popcorn Shrimp', 'Breaded Fish Fillets', 'Salmon Burgers', 'Coconut Shrimp'], [''], GV, F('bag', 5, 9)),
        L('~Frozen Fruit', 2.98, 'bag', 'bag', 'produce', ['Strawberries', 'Mixed Berries', 'Mango Chunks', 'Peaches', 'Smoothie Blend'], [''], GV, F('bag', 4, 4)),
        L('~Frozen Entree', 6.98, 'flatbox', 'flatbox', 'warm', ['Family Size Lasagna', 'Chicken Wings', 'Meatballs', 'Burritos 8 ct', 'Corn Dogs', 'Burgers 12 ct'], [''], GV, F('burrito', 4, 12)),
        L('Frozen Pizza', 4.98, 'flatbox', 'flatbox', [0xc62828, 0x1565c0], ['Pepperoni', 'Supreme', 'Four Cheese', 'Sausage', 'Margherita', 'BBQ Chicken'], ['Rising Crust', 'Thin Crust'], GV, F('pizzabox', 6, 15)),
        L('Ice Cream', 3.48, 'pint', 'quart', 'pastel', ['Vanilla', 'Chocolate', 'Cookies & Cream', 'Mint Chip', 'Butter Pecan', 'Rocky Road', 'Strawberry'], ['48 oz', 'Pint'], GV, F('pint', 5, 5)),
        L('Frozen Vegetables', 1.18, 'bag', 'bag', [0x2e7d32, 0xf9a825], ['Peas', 'Corn', 'Mixed Vegetables', 'Broccoli Florets', 'Green Beans', 'Stir Fry Mix'], ['12 oz'], GV, F('bag', 3, 4)),
        L('~Frozen Meal', 2.98, 'flatbox', 'flatbox', 'warm', ['Lasagna', 'Salisbury Steak', 'Chicken Pot Pie', 'Mac & Cheese', 'Fettuccine Alfredo', 'Teriyaki Chicken'], [''], GV, F('bag', 3, 12)),
        L('~Frozen Snacks', 4.48, 'bag', 'bag', 'warm', ['Pizza Rolls', 'Mozzarella Sticks', 'Chicken Nuggets', 'Popcorn Chicken', 'Taquitos', 'Egg Rolls', 'Bagel Bites'], [''], GV, F('bag', 8, 6)),
        L('~Frozen Breakfast', 2.68, 'box', 'box', 'warm', ['Waffles', 'Pancakes', 'Breakfast Burritos', 'French Toast Sticks', 'Sausage Biscuits'], [''], GV, F('burrito', 4, 8)),
        L('Frozen Fries', 2.98, 'bag', 'bigbag', [0xf9a825], ['Crinkle Cut', 'Shoestring', 'Steak Fries', 'Tater Tots', 'Hash Browns'], [''], GV, F('fries', 5, 6)),
        L('Ice Pops', 2.48, 'box', 'box', 'bright', ['Fruit Bars', 'Fudge Bars', 'Ice Cream Sandwiches', 'Freezer Pops'], ['12 ct'], GV, F('lolly', 6, 3)),
        L('Ice', 2.47, 'bag', 'bigbag', [0xb3e5fc], ['Bagged'], ['10 lb', '20 lb'], [''], null),
    ],
    alcohol: [
        L('~Malt Beverage', 9.98, 'case', 'case', 'bright', ['Hard Lemonade', 'Hard Cider', 'Hard Iced Tea', 'Margarita Cans', 'Spiked Punch'], ['6 Pack', '12 Pack'], [''], { m: 'can', alcohol: 1.1 }),
        L('Beer', 9.98, 'case', 'case', [0xc8892a, 0x1565c0, 0xfdd835, 0xc62828], ['Light Lager', 'Lager', 'IPA', 'Amber Ale', 'Wheat Beer', 'Stout', 'Mexican Lager', 'Pilsner'], ['12 Pack', '6 Pack', '24 Pack'], [''], { m: 'bottle', alcohol: 1.0 }),
        L('Hard Seltzer', 15.98, 'case', 'case', 'pastel', ['Black Cherry', 'Lime', 'Mango', 'Variety'], ['12 Pack'], [''], { m: 'can', alcohol: 1.0 }),
        L('~Wine', 7.98, 'bottle', 'bottle', [0x6a1b9a, 0xfff59d, 0xf8bbd0], ['Cabernet Sauvignon', 'Merlot', 'Pinot Noir', 'Chardonnay', 'Pinot Grigio', 'Moscato', 'Rosé', 'Sweet Red'], ['750 ml'], [''], { m: 'bottle', alcohol: 1.3 }),
        L('~Spirits', 14.98, 'bottle', 'bottle', [0xb5651d, 0xdfe9f2, 0x8d6e63], ['Whiskey', 'Vodka', 'Rum', 'Tequila', 'Gin', 'Spiced Rum'], ['750 ml', '1.75 L'], [''], { m: 'shot', alcohol: 2.0 }),
    ],
    cleaning: [
        L('~Floor Care', 4.97, 'bottle', 'jug', 'cool', ['Floor Cleaner', 'Carpet Shampoo', 'Wood Polish', 'Vacuum Bags', 'Mop Refills', 'Dusting Spray', 'Oven Cleaner', 'Stainless Steel Cleaner', 'Mold Remover', 'Rubber Gloves'], [''], GV),
        L('All Purpose Cleaner', 2.97, 'bottle', 'bottle', 'cool', ['Lemon', 'Lavender', 'Original', 'Bleach'], ['32 oz'], GV),
        L('Dish Soap', 1.97, 'bottle', 'smallbottle', 'cool', ['Original', 'Lemon', 'Apple Blossom', 'Ultra'], ['24 oz', '48 oz'], GV),
        L('Dishwasher Pods', 6.97, 'tallbox', 'tallbox', 'cool', ['Lemon', 'Fresh'], ['45 ct', '82 ct'], GV),
        L('Bleach', 3.48, 'jug', 'gallon', [0xf5f5f5], ['Regular', 'Splashless', 'Lemon'], [''], GV),
        L('Disinfecting Wipes', 3.97, 'can', 'bigcan', 'cool', ['Lemon', 'Fresh', 'Unscented'], ['75 ct'], GV),
        L('Glass Cleaner', 2.47, 'bottle', 'bottle', [0x29b6f6], ['Original', 'Ammonia Free'], [''], GV),
        L('Toilet Bowl Cleaner', 2.27, 'bottle', 'bottle', [0x1565c0], ['Gel', 'Bleach'], [''], GV),
        L('Sponges', 2.97, 'blister', 'blister', 'bright', ['Scrub', 'Non-Scratch', 'Magic Eraser'], ['6 ct'], GV),
        L('Trash Bags', 8.97, 'tallbox', 'tallbox', [0x212121, 0xfafafa], ['Tall Kitchen', 'Large Outdoor', 'Odor Shield'], ['40 ct', '90 ct'], GV),
        L('Air Freshener', 2.97, 'can', 'bigcan', 'pastel', ['Linen', 'Hawaiian Breeze', 'Apple Cinnamon', 'Lavender', 'Vanilla'], [''], GV),
        L('~Mop & Broom', 12.97, 'hanging', 'hanging', 'bright', ['Spin Mop', 'Sponge Mop', 'Angle Broom', 'Push Broom', 'Dust Pan Set'], [''], MAIN),
    ],
    paper: [
        L('Paper Towels', 9.97, 'roll', 'roll', [0xfafafa], ['Select-A-Size', 'Full Sheet', 'Ultra Strong'], ['6 Rolls', '12 Rolls'], GV),
        L('Toilet Paper', 11.97, 'roll', 'roll', [0xfafafa, 0xe3f2fd], ['Ultra Soft', 'Ultra Strong', 'Septic Safe', 'Everyday'], ['12 Mega Rolls', '24 Rolls'], GV),
        L('Facial Tissue', 1.27, 'box', 'smallbox', 'pastel', ['Everyday', 'Lotion', 'Cube'], ['1 Box', '3 Pack'], GV),
        L('Paper Plates', 4.97, 'pack', 'pack', [0xfafafa], ['Everyday', 'Heavy Duty', 'Dessert'], ['100 ct'], GV),
        L('Napkins', 2.97, 'pack', 'pack', [0xfafafa], ['Everyday', 'Dinner'], ['250 ct'], GV),
        L('Plastic Cutlery', 2.97, 'box', 'smallbox', [0xfafafa], ['Forks', 'Spoons', 'Knives', 'Combo'], ['48 ct'], GV),
        L('~Food Storage', 2.97, 'box', 'flatbox', 'cool', ['Aluminum Foil', 'Plastic Wrap', 'Gallon Zipper Bags', 'Quart Zipper Bags', 'Sandwich Bags', 'Parchment Paper'], [''], GV),
    ],
    snacks: [
        L('Potato Chips', 2.98, 'bag', 'bag', 'warm', ['Original', 'Sour Cream & Onion', 'Barbecue', 'Salt & Vinegar', 'Cheddar', 'Jalapeño', 'Kettle Cooked', 'Ruffled'], ['Family Size', '8 oz'], GV, F('bag', 8, 4)),
        L('Tortilla Chips', 2.98, 'bag', 'bag', [0xf9a825, 0xc62828], ['Restaurant Style', 'Lime', 'Nacho Cheese', 'Rounds', 'Scoops'], [''], GV, F('bag', 8, 4)),
        L('Pretzels', 2.48, 'bag', 'bag', [0x8d6e63], ['Twists', 'Rods', 'Mini', 'Honey Mustard'], [''], GV, F('bag', 6, 3)),
        L('Popcorn', 3.48, 'box', 'box', [0xfdd835], ['Butter', 'Movie Theater', 'Kettle Corn', 'Light'], ['6 ct'], GV, F('bag', 6, 3)),
        L('Crackers', 2.98, 'box', 'box', 'warm', ['Saltines', 'Cheese Crackers', 'Butter Crackers', 'Wheat Thins', 'Graham Crackers', 'Animal Crackers'], [''], GV, F('bag', 8, 3)),
        L('Cookies', 2.98, 'box', 'box', [0x5d4037, 0x1565c0], ['Chocolate Sandwich', 'Chocolate Chip', 'Fudge Stripe', 'Vanilla Wafers', 'Oatmeal', 'Peanut Butter Sandwich'], [''], GV, F('bar', 8, 4)),
        L('~Candy', 1.25, 'bag', 'bag', 'bright', ['Milk Chocolate Bar', 'Peanut Butter Cups', 'Gummy Bears', 'Sour Worms', 'Fruit Chews', 'Peppermints', 'Jelly Beans', 'Caramels', 'Licorice'], ['Share Size', 'Bag'], [''], F('gummies', 6, 3)),
        L('Granola Bars', 3.18, 'box', 'box', 'earth', ['Oats & Honey', 'Chocolate Chip', 'Peanut Butter', 'Protein'], ['12 ct'], GV, F('bar', 6, 5)),
        L('Nuts', 4.48, 'jar', 'jar', 'earth', ['Mixed Nuts', 'Peanuts', 'Cashews', 'Almonds', 'Pistachios', 'Trail Mix'], [''], GV, F('bag', 8, 5)),
        L('Jerky', 5.98, 'bag', 'bag', [0x5d4037], ['Original', 'Teriyaki', 'Peppered', 'Sweet & Hot'], [''], [''], F('bar', 5, 6)),
        L('Soda', 6.98, 'case', 'case', [0xc62828, 0x2e7d32, 0x1565c0, 0x5d4037, 0xef6c00], ['Cola', 'Diet Cola', 'Lemon Lime', 'Root Beer', 'Orange', 'Ginger Ale', 'Dr. Thunder', 'Mountain Lightning'], ['12 Pack', '2 Liter'], GV, F('can', 3, 5, 'can')),
        L('Water', 3.98, 'case', 'case', [0x29b6f6], ['Purified', 'Spring', 'Sparkling Lime', 'Sparkling Berry'], ['24 Pack'], GV, F('can', 3, 3, 'can')),
        L('Sports Drink', 1.0, 'bottle', 'bottle', 'bright', ['Fruit Punch', 'Lemon Lime', 'Cool Blue', 'Orange', 'Grape'], ['28 oz'], [''], F('can', 3, 6, 'can')),
        L('Energy Drink', 2.48, 'can', 'can', [0x2e7d32, 0x212121, 0xc62828], ['Original', 'Sugar Free', 'Tropical', 'Berry'], ['16 oz'], [''], F('can', 3, 5, 'can')),
        L('Juice', 2.48, 'bottle', 'jug', 'warm', ['Apple', 'Grape', 'Cranberry', 'Fruit Punch', 'Tropical'], ['64 oz'], GV, F('drinkcup', 5, 5)),
        L('Coffee', 7.98, 'bag', 'bag', [0x3e2723], ['Classic Roast', 'Dark Roast', 'Breakfast Blend', 'Decaf', 'K-Cup Pods'], [''], GV, null),
        L('Tea', 2.98, 'box', 'smallbox', 'earth', ['Black', 'Green', 'Chamomile', 'Iced Tea Mix'], ['100 ct'], GV, null),
    ],
    grocery: [
        L('~Cereal', 3.48, 'box', 'cereal', 'bright', ['Frosted Flakes', 'Honey Nut O\'s', 'Crispy Rice', 'Raisin Bran', 'Fruit Rings', 'Frosted Shredded Wheat', 'Cinnamon Crunch', 'Corn Flakes', 'Chocolate Puffs', 'Marshmallow Mateys'], [''], GV, F('bag', 8, 5)),
        L('Oatmeal', 2.98, 'tallbox', 'tallbox', 'earth', ['Old Fashioned', 'Quick', 'Maple & Brown Sugar Packets', 'Apple Cinnamon Packets'], [''], GV, F('bag', 6, 6)),
        L('~Pasta', 1.0, 'box', 'smallbox', [0x1565c0], ['Spaghetti', 'Penne', 'Elbows', 'Rotini', 'Fettuccine', 'Angel Hair', 'Lasagna Noodles', 'Egg Noodles'], [''], GV, F('bag', 4, 8)),
        L('Pasta Sauce', 1.98, 'jar', 'jar', [0xc62828], ['Traditional', 'Marinara', 'Alfredo', 'Garlic & Herb', 'Meat'], ['24 oz'], GV, F('pint', 4, 5)),
        L('Rice', 2.48, 'bag', 'bag', [0xfafafa], ['Long Grain White', 'Jasmine', 'Brown', 'Instant', 'Spanish Rice Mix'], ['2 lb', '5 lb'], GV, F('bag', 6, 7)),
        L('Canned Vegetables', 0.74, 'can', 'can', [0x2e7d32, 0xf9a825], ['Green Beans', 'Whole Kernel Corn', 'Sweet Peas', 'Mixed Vegetables', 'Diced Tomatoes', 'Carrots', 'Spinach'], [''], GV, F('bag', 3, 4)),
        L('Canned Beans', 0.88, 'can', 'can', [0x6d4c41, 0xc62828], ['Black', 'Pinto', 'Kidney', 'Baked', 'Refried', 'Chickpeas'], [''], GV, F('bag', 3, 6)),
        L('Soup', 1.28, 'can', 'can', [0xc62828, 0xfafafa], ['Chicken Noodle', 'Tomato', 'Cream of Mushroom', 'Vegetable Beef', 'Chili', 'Clam Chowder'], [''], GV, F('pint', 3, 8)),
        L('~Canned Meat', 1.98, 'can', 'smallcan', [0x1565c0], ['Chunk Tuna', 'Chicken Breast', 'Spam', 'Vienna Sausage', 'Corned Beef Hash'], [''], GV, F('bag', 3, 9)),
        L('Mac & Cheese', 0.58, 'box', 'smallbox', [0x1565c0, 0xf9a825], ['Original', 'Shells & Cheese', 'White Cheddar', 'Spirals'], [''], GV, F('bag', 3, 7)),
        L('Ramen', 0.25, 'pack', 'smallbox', [0xc62828, 0xf9a825], ['Chicken', 'Beef', 'Shrimp', 'Spicy'], [''], [''], F('bag', 2, 6)),
        L('Peanut Butter', 2.48, 'jar', 'jar', [0x8d6e63], ['Creamy', 'Crunchy', 'Natural'], ['16 oz', '40 oz'], GV, F('bar', 6, 6)),
        L('Jelly', 1.98, 'jar', 'jar', [0x6a1b9a, 0xc62828], ['Grape', 'Strawberry Jam', 'Apricot Preserves'], [''], GV, F('bar', 6, 3)),
        L('~Condiments', 1.68, 'bottle', 'smallbottle', 'warm', ['Ketchup', 'Yellow Mustard', 'Mayonnaise', 'Ranch Dressing', 'Italian Dressing', 'BBQ Sauce', 'Hot Sauce', 'Soy Sauce', 'Relish'], [''], GV),
        L('~Baking', 2.48, 'bag', 'bag', [0xfafafa, 0x8d6e63], ['All Purpose Flour', 'Granulated Sugar', 'Brown Sugar', 'Powdered Sugar', 'Baking Soda', 'Cornmeal'], [''], GV),
        L('~Cake Mix', 1.0, 'box', 'box', 'pastel', ['Yellow Cake', 'Chocolate Fudge Cake', 'Brownie', 'Funfetti', 'Cornbread', 'Pancake'], [''], GV, F('slice', 4, 5)),
        L('~Spices', 1.24, 'jar', 'jar', 'earth', ['Black Pepper', 'Garlic Powder', 'Onion Powder', 'Chili Powder', 'Cinnamon', 'Paprika', 'Italian Seasoning', 'Taco Seasoning', 'Salt'], [''], GV),
        L('Cooking Oil', 3.48, 'bottle', 'jug', [0xfdd835], ['Vegetable', 'Canola', 'Olive', 'Cooking Spray'], [''], GV),
        L('Tortillas', 2.48, 'bag', 'bag', [0xf5f5f5], ['Flour', 'Corn', 'Whole Wheat', 'Taco Shells'], [''], GV, F('taco', 6, 6)),
        L('Baby Food', 1.12, 'jar', 'smallcan', 'pastel', ['Apple', 'Banana', 'Carrot', 'Sweet Potato', 'Pear'], [''], ['Parent\'s Choice'], F('pint', 2, 3)),
    ],
    health: [
        L('~Health Aid', 6.97, 'box', 'smallbox', 'cool', ['Sleep Aid', 'Motion Sickness', 'Nicotine Gum', 'Glucose Tablets', 'Test Strips', 'Lancets', 'Knee Brace', 'Wrist Brace', 'Compression Socks', 'Cold Pack', 'Earplugs', 'Pregnancy Test'], [''], EQ),
        L('~Pain Reliever', 4.97, 'box', 'smallbox', 'cool', ['Ibuprofen', 'Acetaminophen', 'Naproxen', 'Aspirin', 'Migraine Relief'], ['100 ct', '24 ct'], EQ),
        L('~Cold & Flu', 6.97, 'box', 'smallbox', [0x1565c0, 0x283593], ['Daytime', 'Nighttime', 'Cough Syrup', 'Sinus', 'Sore Throat Lozenges'], [''], EQ),
        L('~Allergy', 9.97, 'box', 'smallbox', [0x6a1b9a], ['Loratadine', 'Cetirizine', 'Fexofenadine', 'Nasal Spray'], [''], EQ),
        L('~Digestive', 4.97, 'bottle', 'smallbottle', 'pastel', ['Antacid', 'Pink Bismuth', 'Laxative', 'Anti-Diarrheal', 'Fiber'], [''], EQ),
        L('~Vitamins', 7.97, 'bottle', 'smallbottle', 'bright', ['Multivitamin', 'Vitamin C', 'Vitamin D3', 'Fish Oil', 'Gummy Vitamins', 'Melatonin', 'B12', 'Calcium'], [''], ['Spring Valley']),
        L('~First Aid', 3.47, 'blister', 'blister', [0xc62828, 0xfafafa], ['Bandages', 'Gauze', 'Medical Tape', 'Antibiotic Ointment', 'Hydrogen Peroxide', 'Rubbing Alcohol', 'First Aid Kit'], [''], EQ),
        L('~Health Device', 24.97, 'box', 'box', [0xfafafa, 0x1565c0], ['Thermometer', 'Blood Pressure Monitor', 'Heating Pad', 'Pill Organizer'], [''], EQ),
        L('~Eye Care', 5.97, 'box', 'smallbox', [0x29b6f6], ['Eye Drops', 'Contact Solution', 'Reading Glasses'], [''], EQ),
    ],
    personal: [
        L('~Grooming', 4.97, 'blister', 'blister', 'mono', ['Dental Floss', 'Whitening Strips', 'Denture Cleanser', 'Beard Oil', 'Aftershave', 'Beard Trimmer', 'Nail Clippers', 'Tweezers', 'Hair Ties', 'Bobby Pins', 'Lip Balm', 'Foot Cream'], [''], EQ),
        L('Shampoo', 3.97, 'bottle', 'bottle', 'pastel', ['Moisturizing', 'Volumizing', 'Anti-Dandruff', '2-in-1', 'Clarifying'], ['12 oz'], EQ),
        L('Conditioner', 3.97, 'bottle', 'bottle', 'pastel', ['Moisturizing', 'Smoothing', 'Color Safe'], ['12 oz'], EQ),
        L('Body Wash', 4.47, 'bottle', 'bottle', 'cool', ['Ocean', 'Shea Butter', 'Charcoal', 'Lavender', 'Sport'], ['18 oz'], EQ),
        L('Deodorant', 2.97, 'tube', 'tube', 'cool', ['Cool Wave', 'Powder Fresh', 'Unscented', 'Sport', 'Clinical'], [''], EQ),
        L('Toothpaste', 1.97, 'box', 'smallbox', [0xfafafa, 0xc62828], ['Whitening', 'Cavity Protection', 'Sensitive', 'Kids Bubblegum'], [''], EQ),
        L('Toothbrush', 2.97, 'blister', 'blister', 'bright', ['Soft', 'Medium', 'Electric'], ['2 Pack'], EQ),
        L('Mouthwash', 4.97, 'bottle', 'bottle', [0x2e7d32, 0x1565c0], ['Mint', 'Whitening', 'Alcohol Free'], ['1 L'], EQ),
        L('Razors', 8.97, 'blister', 'blister', 'mono', ['Disposable', '5-Blade', 'Refill Cartridges', 'Shave Gel'], [''], EQ),
        L('~Feminine Care', 6.97, 'box', 'box', 'pastel', ['Pads', 'Tampons', 'Liners'], ['36 ct'], EQ),
        L('~Soap', 2.97, 'box', 'smallbox', 'pastel', ['Bar Soap', 'Hand Soap', 'Hand Sanitizer'], [''], EQ),
        L('Lotion', 4.97, 'bottle', 'bottle', 'pastel', ['Daily Moisture', 'Cocoa Butter', 'Unscented', 'Sunscreen SPF 50', 'Aloe Gel'], [''], EQ),
        L('~Cotton', 1.97, 'bag', 'bag', [0xfafafa], ['Cotton Balls', 'Cotton Swabs', 'Cotton Rounds'], [''], EQ),
    ],
    beauty: [
        L('Foundation', 6.97, 'tube', 'tube', [0xd7ccc8, 0xbcaaa4, 0x8d6e63, 0x5d4037], ['Fair', 'Light', 'Medium', 'Tan', 'Deep'], [''], ['Fl!rt', 'Onyx']),
        L('Lipstick', 4.97, 'tube', 'tube', [0xc62828, 0xad1457, 0xf48fb1, 0x6d4c41], ['Red', 'Berry', 'Nude', 'Pink', 'Plum'], [''], ['Fl!rt', 'Onyx']),
        L('Mascara', 5.97, 'tube', 'tube', [0x212121], ['Volumizing', 'Lengthening', 'Waterproof'], [''], ['Fl!rt', 'Onyx']),
        L('Eyeshadow Palette', 7.97, 'blister', 'blister', 'bright', ['Neutrals', 'Smoky', 'Sunset', 'Galaxy'], [''], ['Fl!rt']),
        L('Nail Polish', 2.97, 'bottle', 'smallbottle', 'bright', ['Red', 'Coral', 'Black', 'Glitter', 'Clear Top Coat', 'Lilac', 'Mint'], [''], ['Fl!rt']),
        L('Hair Color', 7.97, 'box', 'smallbox', [0x3e2723, 0x6d4c41, 0xfdd835, 0x212121, 0xc62828], ['Black', 'Dark Brown', 'Light Brown', 'Blonde', 'Red'], [''], [''], null),
        L('~Hair Tools', 19.97, 'box', 'box', 'mono', ['Hair Dryer', 'Flat Iron', 'Curling Iron', 'Hair Clippers'], [''], ['Conair', 'Remington']),
        L('~Hair Care', 3.97, 'bottle', 'smallbottle', 'cool', ['Hair Spray', 'Gel', 'Mousse', 'Dry Shampoo', 'Hair Oil'], [''], EQ),
        L('~Fragrance', 14.97, 'box', 'smallbox', [0x6a1b9a, 0x212121, 0xf8bbd0], ['Body Mist Vanilla', 'Body Spray Ocean', 'Cologne', 'Perfume'], [''], [''], null),
        L('~Skin Care', 8.97, 'jar', 'jar', 'pastel', ['Face Wash', 'Moisturizer', 'Face Masks', 'Acne Treatment', 'Micellar Water'], [''], EQ),
    ],
    clearance: [
        L('~Clearance', 1.0, 'box', 'box', 'bright', ['Mystery Gadget', 'Discontinued Mug', 'Dented Can Soup', 'Last Season Throw Pillow', 'Phone Case (Wrong Model)', 'Half a Lamp', 'Expired Coupon Book', 'Odd Sock Pack', 'Unpopular Board Game', 'Novelty Spatula', 'Seasonal Candle (Pumpkin)', 'Off-Brand Charger', 'Broken Box Toaster', 'Single Flip Flop', 'Generic Action Figure', 'Bent Picture Frame', 'Neon Fanny Pack', 'Assorted Cords', 'Rubber Duck', 'Mystery Snack'], [''], [''], null),
    ],
    garden: [
        L('~Seeds', 1.47, 'blister', 'blister', 'produce', ['Tomato Seeds', 'Sunflower Seeds', 'Basil Seeds', 'Zinnia Seeds', 'Pepper Seeds', 'Wildflower Mix'], [''], ['Expert Gardener']),
        L('~Potted Plant', 9.97, 'pot', 'pot', [0x2e7d32, 0xc62828, 0xfdd835, 0x6a1b9a], ['Petunias', 'Geraniums', 'Marigolds', 'Hanging Basket', 'Succulent', 'Rose Bush', 'Hosta', 'Mums'], [''], [''], null),
        L('~Soil', 4.97, 'bag', 'bigbag', [0x5d4037, 0x2e7d32], ['Potting Mix', 'Garden Soil', 'Topsoil', 'Mulch Red', 'Mulch Brown', 'Peat Moss'], [''], ['Expert Gardener']),
        L('~Fertilizer', 12.97, 'bag', 'bigbag', [0x2e7d32, 0x1565c0], ['Lawn Food', 'Weed & Feed', 'Plant Food', 'Grass Seed'], [''], ['Expert Gardener']),
        L('~Garden Tools', 9.97, 'hanging', 'hanging', [0x2e7d32, 0xef6c00], ['Shovel', 'Rake', 'Hoe', 'Pruning Shears', 'Trowel', 'Gloves', 'Hose', 'Sprinkler', 'Watering Can'], [''], ['Expert Gardener']),
        L('~Outdoor', 24.97, 'bigbox', 'bigbox', [0x212121, 0x6d4c41], ['Charcoal Grill', 'Bag of Charcoal', 'Patio Chair', 'Solar Path Lights', 'Bird Feeder', 'Planter Pot', 'Fire Pit'], [''], ['Expert Grill', 'Mainstays']),
        L('~Pest Control', 6.97, 'bottle', 'bottle', [0xfdd835, 0xc62828], ['Bug Spray', 'Ant Killer', 'Weed Killer', 'Mosquito Repellent', 'Mouse Traps'], [''], [''], null),
    ],
    auto: [
        L('Motor Oil', 24.97, 'jug', 'gallon', [0xfdd835, 0x212121], ['5W-30', '5W-20', '10W-30', '0W-20', 'High Mileage 5W-30'], ['5 qt'], ['SuperTech']),
        L('~Auto Fluid', 4.97, 'jug', 'gallon', 'bright', ['Antifreeze', 'Windshield Washer Fluid', 'Transmission Fluid', 'Brake Fluid', 'Power Steering Fluid'], [''], ['SuperTech']),
        L('Car Battery', 119.0, 'bigbox', 'bigbox', [0x212121, 0xc62828], ['Group 24F', 'Group 35', 'Group 65', 'Group 51R'], [''], ['EverStart']),
        L('~Car Care', 6.97, 'bottle', 'bottle', 'cool', ['Car Wash Soap', 'Tire Shine', 'Wax', 'Interior Wipes', 'Glass Cleaner'], [''], ['Armor All', 'Meguiar\'s']),
        L('~Car Accessory', 9.97, 'blister', 'blister', 'mono', ['Air Freshener Tree', 'Phone Mount', 'Seat Cover', 'Floor Mats', 'Steering Wheel Cover', 'USB Car Charger', 'Wiper Blades', 'Jumper Cables', 'Tire Gauge'], [''], ['Auto Drive']),
        L('Tire', 89.0, 'tire', 'tire', [0x212121], ['All Season 195/65R15', 'All Season 205/55R16', 'All Season 215/60R16', 'Truck 265/70R17', 'Performance 225/45R17'], [''], ['Douglas', 'Goodyear']),
    ],
    hardware: [
        L('~Hand Tool', 9.97, 'blister', 'blister', [0xef6c00, 0x212121], ['Hammer', 'Screwdriver Set', 'Pliers', 'Adjustable Wrench', 'Tape Measure', 'Utility Knife', 'Level', 'Socket Set', 'Hex Key Set', 'Stud Finder'], [''], ['Hyper Tough']),
        L('~Power Tool', 39.97, 'bigbox', 'bigbox', [0xfdd835, 0x212121], ['Cordless Drill', 'Circular Saw', 'Jigsaw', 'Orbital Sander', 'Impact Driver', 'Shop Vac'], [''], ['Hyper Tough']),
        L('~Fasteners', 2.97, 'blister', 'blister', 'metal', ['Wood Screws', 'Drywall Screws', 'Nails', 'Wall Anchors', 'Picture Hangers', 'Zip Ties', 'Duct Tape', 'Electrical Tape', 'Super Glue'], [''], ['Hyper Tough']),
        L('~Electrical', 4.97, 'blister', 'blister', 'mono', ['Extension Cord', 'Power Strip', 'LED Bulbs 4 pk', 'Light Switch', 'Outlet', 'Smoke Detector', 'Batteries AA 24 pk', 'Batteries AAA 24 pk', 'Flashlight'], [''], ['Hyper Tough', 'Great Value']),
        L('~Plumbing', 6.97, 'blister', 'blister', 'metal', ['Plunger', 'Drain Cleaner', 'Faucet Aerator', 'Plumber\'s Tape', 'Shower Head', 'Toilet Flapper'], [''], ['Hyper Tough']),
        L('~Storage', 12.97, 'bigbox', 'bigbox', [0x212121, 0xfafafa, 0x1565c0], ['Storage Tote 18 gal', 'Storage Tote 27 gal', 'Tool Box', 'Shelving Unit', 'Step Stool', 'Ladder'], [''], ['Hyper Tough', 'Mainstays']),
    ],
    paint: [
        L('Interior Paint', 26.97, 'bucket', 'paintcan', [0xfafafa, 0xd7ccc8, 0x90caf9, 0xa5d6a7, 0xfff59d, 0xbcaaa4], ['Ultra White', 'Agreeable Gray', 'Sky Blue', 'Sage', 'Butter', 'Greige', 'Navy', 'Charcoal'], ['Gallon', 'Quart'], ['Glidden']),
        L('Spray Paint', 3.98, 'can', 'bigcan', 'bright', ['Gloss Black', 'Flat White', 'Red', 'Royal Blue', 'Hunter Green', 'Metallic Gold', 'Primer', 'Clear Coat'], [''], ['Rust-Oleum']),
        L('~Painting Supplies', 4.97, 'blister', 'blister', [0x1565c0, 0xfafafa], ['Roller Kit', 'Brush Set', 'Painter\'s Tape', 'Drop Cloth', 'Paint Tray', 'Spackle', 'Sandpaper'], [''], ['Hyper Tough']),
        L('Stain', 9.97, 'bucket', 'quart', [0x6d4c41, 0x8d6e63, 0x3e2723], ['Golden Oak', 'Dark Walnut', 'Espresso', 'Deck Sealer'], [''], ['Minwax']),
    ],
    home: [
        L('Throw Pillow', 9.97, 'folded', 'pack', 'fabric', ['Velvet', 'Chunky Knit', 'Boho', 'Faux Fur', 'Striped', 'Plaid'], [''], ['Better Homes & Gardens', 'Mainstays']),
        L('Candle', 4.97, 'jar', 'jar', 'pastel', ['Vanilla', 'Fresh Linen', 'Apple Cinnamon', 'Sea Salt', 'Pumpkin Spice', 'Lavender'], ['3-Wick', 'Jar'], ['Better Homes & Gardens']),
        L('Picture Frame', 6.97, 'flatbox', 'blister', 'mono', ['4x6', '5x7', '8x10', 'Collage'], ['Black', 'White', 'Wood'], MAIN),
        L('~Lamp', 19.97, 'bigbox', 'box', 'mono', ['Table Lamp', 'Floor Lamp', 'Desk Lamp', 'String Lights'], [''], MAIN),
        L('Rug', 29.97, 'roll', 'roll', 'fabric', ['5x7 Area Rug', 'Runner', 'Doormat', 'Bath Mat'], [''], MAIN),
        L('Curtains', 12.97, 'pack', 'pack', 'fabric', ['Blackout Panel', 'Sheer Panel', 'Curtain Rod'], [''], MAIN),
        L('~Wall Decor', 14.97, 'flatbox', 'blister', 'earth', ['Mirror', 'Canvas Print', 'Wall Clock', 'Floating Shelf', 'Live Laugh Love Sign'], [''], ['Better Homes & Gardens']),
    ],
    furniture: [
        L('~Furniture', 49.0, 'bigbox', 'bigbox', [0x6d4c41, 0x212121, 0xfafafa], ['Bookcase', 'TV Stand', 'Nightstand', 'Desk', 'Office Chair', 'Futon', 'Bar Stool', 'Dresser', 'Coffee Table', 'Bed Frame', 'Shoe Rack', 'Folding Table', 'Bean Bag', 'Gaming Chair', 'Recliner'], [''], MAIN),
    ],
    laundry: [
        L('~Laundry Extra', 5.97, 'box', 'box', 'cool', ['Washing Soda', 'Borax', 'Color Catcher Sheets', 'Wrinkle Release Spray', 'Starch Spray', 'Washer Cleaner', 'Mesh Laundry Bags'], [''], GV),
        L('Laundry Detergent', 11.97, 'jug', 'gallon', [0xef6c00, 0x1565c0, 0x2e7d32], ['Original', 'Free & Clear', 'Spring Fresh', 'Pods'], ['92 oz', '150 oz'], GV),
        L('Fabric Softener', 4.97, 'jug', 'halfjug', 'pastel', ['Liquid', 'Dryer Sheets', 'Scent Beads'], [''], GV),
        L('Stain Remover', 3.97, 'bottle', 'bottle', [0xf8bbd0, 0xfdd835], ['Spray', 'Gel Stick', 'Oxi Powder'], [''], GV),
        L('~Laundry Accessory', 9.97, 'bigbox', 'box', 'mono', ['Laundry Basket', 'Hamper', 'Ironing Board', 'Hangers 50 ct', 'Drying Rack', 'Lint Roller'], [''], MAIN),
    ],
    bedding: [
        L('Sheet Set', 19.97, 'folded', 'pack', 'fabric', ['Microfiber', 'Cotton', 'Jersey'], ['Twin', 'Full', 'Queen', 'King'], MAIN),
        L('Comforter', 29.97, 'pack', 'bigbox', 'fabric', ['Bed in a Bag', 'Reversible', 'Down Alternative'], ['Twin', 'Queen', 'King'], MAIN),
        L('Pillow', 7.97, 'pack', 'pack', [0xfafafa], ['Standard', 'Memory Foam', 'Body Pillow', 'Cooling'], [''], MAIN),
        L('Blanket', 9.97, 'folded', 'pack', 'fabric', ['Fleece Throw', 'Sherpa Throw', 'Weighted Blanket', 'Electric Blanket'], [''], MAIN),
        L('Mattress Topper', 39.97, 'roll', 'roll', [0xfafafa], ['Memory Foam 2 in', 'Mattress Pad'], ['Twin', 'Queen'], MAIN),
    ],
    kitchen: [
        L('~Cookware', 19.97, 'bigbox', 'box', 'mono', ['Frying Pan', 'Sauce Pan', 'Stock Pot', 'Cookware Set', 'Cast Iron Skillet', 'Baking Sheet', 'Muffin Pan', 'Casserole Dish'], [''], MAIN),
        L('~Small Appliance', 24.97, 'bigbox', 'box', 'mono', ['Air Fryer', 'Coffee Maker', 'Toaster', 'Blender', 'Microwave', 'Slow Cooker', 'Electric Kettle', 'Rice Cooker', 'Waffle Maker', 'Hand Mixer'], [''], ['Mainstays', 'Holstein']),
        L('~Utensils', 4.97, 'hanging', 'blister', 'mono', ['Spatula', 'Whisk', 'Tongs', 'Ladle', 'Can Opener', 'Peeler', 'Knife Set', 'Cutting Board', 'Measuring Cups'], [''], MAIN),
        L('~Dinnerware', 9.97, 'box', 'box', 'pastel', ['Dinner Plates', 'Bowls', 'Mugs', 'Drinking Glasses', 'Silverware Set', '16 pc Dinnerware Set'], [''], MAIN),
        L('~Food Storage Containers', 7.97, 'box', 'box', 'cool', ['Glass Set', 'Plastic Set', 'Lunch Box', 'Water Bottle', 'Tumbler'], [''], MAIN),
        L('~Kitchen Textiles', 3.97, 'folded', 'pack', 'fabric', ['Dish Towels', 'Oven Mitts', 'Apron', 'Placemats'], [''], MAIN),
    ],
    bath: [
        L('~Bath Extra', 7.97, 'box', 'box', 'pastel', ['Bath Bombs', 'Loofah', 'Shower Mat', 'Over the Toilet Shelf', 'Towel Bar', 'Vanity Mirror'], [''], MAIN),
        L('Towel', 4.97, 'folded', 'pack', 'fabric', ['Bath Towel', 'Hand Towel', 'Washcloth 6 pk', 'Beach Towel'], [''], MAIN),
        L('Shower Curtain', 9.97, 'pack', 'pack', 'fabric', ['Fabric', 'Liner', 'Hooks'], [''], MAIN),
        L('~Bath Accessory', 6.97, 'box', 'box', 'mono', ['Toothbrush Holder', 'Soap Dispenser', 'Toilet Brush', 'Shower Caddy', 'Bath Scale', 'Wastebasket', 'Plunger'], [''], MAIN),
    ],
    books: [
        L('~Book', 9.97, 'box', 'smallbox', 'bright', ['Romance Paperback', 'Mystery Thriller', 'Cookbook', 'Coloring Book', 'Kids Picture Book', 'Bible', 'Self Help', 'Puzzle Book', 'Manga', 'Fantasy Novel', 'True Crime', 'Biography', 'Sticker Book', 'Workbook Grade 3', 'Diary'], [''], [''], null),
        L('Magazine', 5.99, 'flatbox', 'blister', 'bright', ['Celebrity Gossip', 'Cars', 'Cooking', 'Hunting & Fishing', 'Gaming', 'Home Decor'], [''], [''], null),
    ],
    party: [
        L('Balloons', 3.97, 'blister', 'blister', 'bright', ['Latex 20 ct', 'Number Balloon', 'Happy Birthday Foil', 'Helium Tank'], [''], ['Way to Celebrate']),
        L('~Party Tableware', 2.97, 'pack', 'pack', 'bright', ['Plates', 'Cups', 'Napkins', 'Table Cover'], ['Birthday', 'Dinosaur', 'Unicorn', 'Graduation', 'Plain'], ['Way to Celebrate']),
        L('~Party Supplies', 3.97, 'blister', 'blister', 'bright', ['Candles', 'Party Hats', 'Gift Bags', 'Wrapping Paper', 'Tissue Paper', 'Greeting Card', 'Streamers', 'Piñata', 'Party Favors'], [''], ['Way to Celebrate']),
    ],
    seasonal: [
        L('~Seasonal', 9.97, 'box', 'box', [0xc62828, 0x2e7d32, 0xef6c00, 0xfdd835], ['Christmas Lights', 'Artificial Tree 6 ft', 'Ornaments', 'Inflatable Snowman', 'Stocking', 'Halloween Costume', 'Plastic Pumpkin', 'Fake Cobwebs', 'Easter Basket', 'Fireworks Sparklers', 'Pool Float', 'Beach Chair', 'Sunscreen', 'Snow Shovel', 'Ice Scraper', 'Gingerbread Kit', 'Advent Calendar', 'Valentine Bear', 'Flag Bunting', 'Leaf Bags'], [''], ['Holiday Time', 'Way to Celebrate'], null),
    ],
    sports: [
        L('~Ball', 9.97, 'ball', 'ball', [0xef6c00, 0xfafafa, 0x6d4c41, 0xfdd835], ['Basketball', 'Soccer Ball', 'Football', 'Volleyball', 'Baseballs 2 pk', 'Tennis Balls 3 pk', 'Softball', 'Dodgeball'], [''], ['Athletic Works', 'Franklin']),
        L('~Fitness', 14.97, 'bigbox', 'box', 'mono', ['Dumbbells 10 lb', 'Yoga Mat', 'Kettlebell', 'Resistance Bands', 'Jump Rope', 'Ab Roller', 'Foam Roller'], [''], ['Athletic Works']),
        L('~Camping', 29.97, 'bigbox', 'bigbox', [0x2e7d32, 0xef6c00, 0x1565c0], ['Tent 4 Person', 'Sleeping Bag', 'Camp Chair', 'Cooler 48 qt', 'Lantern', 'Air Mattress', 'Hammock'], [''], ['Ozark Trail']),
        L('~Fishing', 9.97, 'hanging', 'blister', 'cool', ['Rod & Reel Combo', 'Tackle Box', 'Fishing Line', 'Lures Pack', 'Hooks', 'Bobbers', 'Nightcrawlers'], [''], ['Ozark Trail']),
        L('~Bike', 98.0, 'bigbox', 'bigbox', 'bright', ['Mountain Bike 26 in', 'Kids Bike 16 in', 'Cruiser', 'BMX', 'Bike Helmet', 'Bike Lock', 'Scooter'], [''], ['Hyper', 'Huffy']),
        L('~Team Sports', 19.97, 'hanging', 'hanging', 'mono', ['Baseball Glove', 'Bat', 'Shin Guards', 'Hockey Stick', 'Golf Balls', 'Frisbee', 'Cornhole Set'], [''], ['Franklin']),
        L('Water Bottle', 9.97, 'bottle', 'bottle', 'bright', ['Insulated 32 oz', 'Shaker Bottle', 'Sports Bottle'], [''], ['Ozark Trail']),
    ],
    toys: [
        L('Action Figure', 9.97, 'blister', 'blister', 'bright', ['Superhero', 'Space Ranger', 'Ninja', 'Dinosaur', 'Robot', 'Wrestler', 'Monster Truck'], ['6 in', '12 in'], ['Adventure Force', 'Kid Connection']),
        L('Doll', 14.97, 'box', 'box', 'pastel', ['Fashion Doll', 'Baby Doll', 'Doll House', 'Doll Clothes Set'], [''], ['My Life As', 'Kid Connection']),
        L('Building Set', 19.97, 'box', 'box', 'bright', ['Starter Bricks', 'Castle', 'Spaceship', 'City Police', 'Race Car', 'Dinosaur Park'], [''], ['Kid Connection']),
        L('Board Game', 12.97, 'flatbox', 'flatbox', 'bright', ['Monopoly-ish', 'Trouble Bubble', 'Connect Four', 'Jenga Tower', 'Uno Cards', 'Chess Set', 'Candy Path', 'Guess Who', 'Twister', 'Puzzle 1000 pc'], [''], [''], null),
        L('~Outdoor Toy', 9.97, 'bigbox', 'box', 'bright', ['Water Blaster', 'Foam Dart Blaster', 'Bubble Machine', 'Sidewalk Chalk', 'Kite', 'Pogo Stick', 'Slime Kit', 'RC Car'], [''], ['Adventure Force']),
        L('Plush', 7.97, 'ball', 'ball', 'pastel', ['Teddy Bear', 'Unicorn', 'Shark', 'Dinosaur', 'Squishmallow-ish', 'Puppy', 'Kitten', 'Frog'], ['Small', 'Jumbo'], ['Spark Create Imagine']),
        L('~Toy Vehicle', 4.97, 'blister', 'blister', 'bright', ['Die-Cast Car', 'Car 5 Pack', 'Race Track', 'Toy Train Set', 'Fire Truck', 'Dump Truck'], [''], ['Adventure Force']),
        L('~Baby Toy', 9.97, 'box', 'box', 'pastel', ['Stacking Rings', 'Rattle', 'Activity Gym', 'Shape Sorter'], [''], ['Spark Create Imagine']),
    ],
    electronics: [
        L('TV', 248.0, 'bigbox', 'tvbox', [0x212121], ['32 in HD', '43 in 4K', '50 in 4K', '55 in 4K', '65 in 4K', '75 in 4K'], [''], ['onn.', 'TCL', 'Hisense']),
        L('Headphones', 19.97, 'blister', 'blister', 'mono', ['Earbuds', 'Wireless Earbuds', 'Over-Ear', 'Gaming Headset', 'Kids Headphones'], [''], ['onn.']),
        L('~Phone Accessory', 9.97, 'blister', 'blister', 'mono', ['USB-C Cable', 'Lightning Cable', 'Wall Charger', 'Power Bank', 'Phone Case', 'Screen Protector', 'Car Charger'], [''], ['onn.']),
        L('~Video Game', 59.97, 'blister', 'blister', 'bright', ['Racing Game', 'Shooter Game', 'Sports Game', 'Platformer', 'Party Game', 'Open World Game'], ['Switch', 'PS5', 'Xbox'], [''], null),
        L('~Console', 299.0, 'bigbox', 'box', 'mono', ['Game Console', 'Handheld Console', 'Controller', 'Gift Card $25'], [''], [''], null),
        L('~Computer', 199.0, 'bigbox', 'box', 'mono', ['Laptop 14 in', 'Chromebook', 'Tablet 10 in', 'Monitor 24 in', 'Wireless Mouse', 'Keyboard', 'Webcam', 'Printer', 'Ink Cartridge', 'Flash Drive 64 GB', 'SD Card 128 GB'], [''], ['onn.']),
        L('~Home Audio', 29.97, 'bigbox', 'box', 'mono', ['Bluetooth Speaker', 'Soundbar', 'Streaming Stick', 'Smart Speaker', 'Turntable', 'Alarm Clock Radio'], [''], ['onn.']),
        L('Phone', 49.0, 'blister', 'box', 'mono', ['Prepaid Smartphone', 'Flip Phone', 'SIM Kit'], [''], ['Straight Talk', 'Tracfone']),
    ],
    office: [
        L('~Notebook', 0.98, 'flatbox', 'blister', 'bright', ['Spiral 70 Sheet', 'Composition Book', 'Legal Pad', 'Index Cards', 'Sticky Notes'], [''], ['Pen+Gear']),
        L('~Writing', 2.97, 'blister', 'blister', 'bright', ['Ballpoint Pens 20 ct', 'Gel Pens', 'Pencils 24 ct', 'Markers', 'Highlighters', 'Crayons 24 ct', 'Colored Pencils', 'Dry Erase Markers'], [''], ['Pen+Gear']),
        L('~Office Supply', 3.97, 'blister', 'blister', 'mono', ['Stapler', 'Scissors', 'Tape', 'Glue Sticks', 'Binder', 'Folders', 'Printer Paper', 'Envelopes', 'Calculator', 'Ruler', 'Pencil Case', 'Backpack'], [''], ['Pen+Gear']),
    ],
    crafts: [
        L('Yarn', 3.47, 'ball', 'ball', 'fabric', ['Acrylic', 'Chunky', 'Cotton', 'Variegated'], ['Red', 'Navy', 'Cream', 'Teal', 'Purple'], ['Mainstays']),
        L('~Craft Supply', 2.97, 'blister', 'blister', 'bright', ['Hot Glue Gun', 'Glue Sticks 30 ct', 'Glitter', 'Pom Poms', 'Pipe Cleaners', 'Foam Sheets', 'Beads Kit', 'Felt', 'Googly Eyes', 'Popsicle Sticks', 'Canvas 2 pk', 'Acrylic Paint Set', 'Paint Brushes', 'Sewing Kit', 'Fabric by the Yard'], [''], ['Crayola', 'Hello Hobby']),
    ],
    pets: [
        L('Dog Food', 19.97, 'bag', 'bigbag', [0xc62828, 0x1565c0, 0x2e7d32], ['Adult Chicken & Rice', 'Puppy', 'Senior', 'Beef', 'Grain Free'], ['16 lb', '40 lb'], ['Pure Balance', 'Ol\' Roy']),
        L('Cat Food', 12.97, 'bag', 'bag', [0x6a1b9a, 0xef6c00], ['Indoor', 'Kitten', 'Seafood Medley', 'Chicken'], ['7 lb', '16 lb'], ['Special Kitty']),
        L('Wet Pet Food', 0.68, 'can', 'smallcan', 'warm', ['Pate Chicken', 'Chunks in Gravy Beef', 'Tuna', 'Turkey'], ['Dog', 'Cat'], ['Pure Balance', 'Special Kitty']),
        L('Cat Litter', 9.97, 'jug', 'bucket', [0x1565c0, 0x7cb342], ['Clumping', 'Multi-Cat', 'Lightweight'], ['25 lb'], ['Special Kitty']),
        L('Pet Treats', 4.97, 'bag', 'bag', 'warm', ['Dog Biscuits', 'Jerky Treats', 'Dental Chews', 'Rawhide', 'Cat Treats'], [''], ['Pure Balance', 'Ol\' Roy']),
        L('~Pet Supplies', 9.97, 'hanging', 'blister', 'bright', ['Leash', 'Collar', 'Dog Bed', 'Squeaky Toy', 'Food Bowl', 'Cat Toy Mice', 'Litter Box', 'Fish Food', 'Aquarium 10 gal', 'Bird Seed', 'Hamster Cage', 'Poop Bags'], [''], ['Vibrant Life']),
    ],
    boys: [
        L('^Boys', 5.98, 'hanging', 'hanging', 'fabric', ['Graphic Tee', 'Polo', 'Hoodie', 'Long Sleeve Tee', 'Flannel Shirt'], ['S', 'M', 'L'], ['Wonder Nation', 'Athletic Works']),
        L('^Boys', 9.98, 'folded', 'folded', [0x283593, 0x37474f, 0x212121], ['Jeans', 'Joggers', 'Shorts', 'Cargo Pants'], ['S', 'L'], ['Wonder Nation']),
        L('^Boys Pajamas', 9.98, 'folded', 'folded', 'fabric', ['Dino', 'Space', 'Superhero'], [''], ['Wonder Nation']),
    ],
    girls: [
        L('^Girls', 5.98, 'hanging', 'hanging', 'pastel', ['Graphic Tee', 'Tank Top', 'Hoodie', 'Sweater', 'Ruffle Blouse'], ['S', 'M', 'L'], ['Wonder Nation']),
        L('^Girls', 8.98, 'folded', 'folded', [0x283593, 0xf48fb1, 0x212121], ['Jeggings', 'Leggings', 'Shorts', 'Skirt'], ['S', 'L'], ['Wonder Nation']),
        L('^Girls', 12.98, 'hanging', 'hanging', 'pastel', ['Sundress', 'Party Dress', 'Tutu Dress'], [''], ['Wonder Nation']),
    ],
    baby: [
        L('Diapers', 24.97, 'case', 'bigbox', [0x29b6f6, 0xfafafa], ['Newborn', 'Size 1', 'Size 2', 'Size 3', 'Size 4', 'Size 5', 'Pull-Ups 3T-4T'], [''], ['Parent\'s Choice']),
        L('Baby Wipes', 2.97, 'pack', 'pack', [0xfafafa, 0x81d4fa], ['Unscented', 'Sensitive', 'Refill 600 ct'], [''], ['Parent\'s Choice']),
        L('Formula', 17.97, 'can', 'bucket', [0xfdd835, 0x1565c0], ['Infant', 'Gentle', 'Sensitive', 'Toddler'], [''], ['Parent\'s Choice']),
        L('~Baby Gear', 49.97, 'bigbox', 'bigbox', 'pastel', ['Car Seat', 'Stroller', 'High Chair', 'Pack N Play', 'Baby Monitor', 'Bouncer', 'Diaper Bag', 'Bottles 3 pk', 'Pacifiers', 'Sippy Cups', 'Baby Bathtub'], [''], ['Monbebe', 'Parent\'s Choice']),
        L('^Baby', 7.98, 'folded', 'folded', 'pastel', ['Bodysuits 5 pk', 'Sleeper', 'Socks 10 pk', 'Bib Set', 'Swaddle'], ['0-3 M', '6-9 M'], ['Garanimals']),
    ],
    shoes: [
        L('Sneakers', 19.98, 'shoebox', 'shoebox', 'mono', ['Running', 'Slip-On', 'High Top', 'Light Up'], ['Mens', 'Womens', 'Kids'], ['Athletic Works']),
        L('Boots', 29.98, 'shoebox', 'shoebox', 'earth', ['Work Boots', 'Rain Boots', 'Snow Boots', 'Chelsea Boots'], ['Mens', 'Womens'], ['Brahma', 'Time and Tru']),
        L('Sandals', 9.98, 'shoebox', 'shoebox', 'bright', ['Flip Flops', 'Slides', 'Sport Sandals', 'Crocs-ish Clogs'], ['Mens', 'Womens', 'Kids'], [''], null),
        L('Dress Shoes', 24.98, 'shoebox', 'shoebox', 'mono', ['Oxfords', 'Loafers', 'Heels', 'Flats'], [''], ['George', 'Time and Tru']),
        L('Slippers', 9.98, 'shoebox', 'shoebox', 'pastel', ['Moccasin', 'Fuzzy Slide', 'Bootie'], [''], [''], null),
    ],
    mens: [
        L('^Mens', 7.98, 'hanging', 'hanging', 'fabric', ['Crew Tee', 'Pocket Tee', 'Polo', 'Hoodie', 'Flannel', 'Button Down', 'Henley', 'Graphic Tee'], ['M', 'L', 'XL'], ['George', 'Athletic Works']),
        L('^Mens', 14.98, 'folded', 'folded', [0x283593, 0x37474f, 0x8d6e63, 0x212121], ['Jeans', 'Khakis', 'Cargo Shorts', 'Sweatpants', 'Athletic Shorts'], ['32x30', '34x32', '36x32'], ['George', 'Wrangler']),
        L('~Mens Basics', 9.98, 'pack', 'pack', 'mono', ['Boxer Briefs 5 pk', 'Crew Socks 10 pk', 'Undershirts 6 pk'], [''], ['George', 'Fruit of the Loom']),
        L('^Mens', 24.98, 'hanging', 'hanging', 'mono', ['Puffer Jacket', 'Rain Jacket', 'Work Jacket', 'Fleece'], [''], ['George']),
    ],
    womens: [
        L('^Womens', 7.98, 'hanging', 'hanging', 'fabric', ['Tee', 'Tank', 'Blouse', 'Cardigan', 'Sweater', 'Tunic', 'Crop Top', 'Hoodie'], ['S', 'M', 'L', 'XL'], ['Time and Tru', 'No Boundaries']),
        L('^Womens', 14.98, 'folded', 'folded', [0x283593, 0x212121, 0x8d6e63, 0xfafafa], ['Skinny Jeans', 'Wide Leg Jeans', 'Leggings', 'Joggers', 'Shorts', 'Skirt'], ['4', '8', '12'], ['Time and Tru', 'No Boundaries']),
        L('^Womens', 16.98, 'hanging', 'hanging', 'fabric', ['Maxi Dress', 'Sundress', 'T-Shirt Dress', 'Wrap Dress'], [''], ['Time and Tru']),
        L('~Womens Accessory', 9.98, 'blister', 'blister', 'fabric', ['Handbag', 'Sunglasses', 'Scarf', 'Hat', 'Belt', 'Wallet'], [''], ['Time and Tru']),
    ],
    jewelry: [
        L('~Jewelry', 14.98, 'blister', 'blister', [0xffd54f, 0xb0bec5, 0xf8bbd0], ['Stud Earrings', 'Hoop Earrings', 'Pendant Necklace', 'Chain Necklace', 'Bracelet', 'Ring', 'Watch', 'Anklet', 'Charm Bracelet', 'Cuff Links'], ['Gold Tone', 'Silver Tone', 'Rose Gold'], [''], null),
    ],
    intimates: [
        L('~Intimates', 9.98, 'hanging', 'hanging', 'pastel', ['Bra', 'Sports Bra', 'Panties 5 pk', 'Shapewear', 'Pajama Set', 'Robe', 'Camisole', 'Socks 6 pk'], ['S', 'M', 'L'], ['Secret Treasures', 'Joyspun']),
    ],
};

// how many each department gets at most (the lines are crossed out to more than this; the cap keeps it ~2000 in all)
const CAP = {
    produce: 64, bakery: 44, deli: 44, meat: 56, dairy: 62, frozen: 84, alcohol: 58, cleaning: 58, paper: 36, snacks: 124,
    grocery: 140, health: 58, personal: 58, beauty: 66, clearance: 20, garden: 50, auto: 46, hardware: 66, paint: 36, home: 40,
    furniture: 15, laundry: 26, bedding: 36, kitchen: 56, bath: 18, books: 21, party: 28, seasonal: 40, sports: 60, toys: 84,
    electronics: 76, office: 25, crafts: 23, pets: 50, boys: 28, girls: 28, baby: 46, shoes: 40, mens: 40, womens: 48,
    jewelry: 30, intimates: 24,
};

/** A small, fixed hash (product names -> stable picks). */
function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
const clean = (s) => s.replace(/\s+/g, ' ').trim();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function palette(p) { return typeof p === 'string' ? PAL[p] : p; }

/** All the products, made from LINES, in department then line order. */
function makeProducts() {
    const out = [];
    const ids = new Set();
    for (const [dept, lines] of Object.entries(LINES)) {
        const cap = CAP[dept] || 50;
        // cross each line out, then deal them round-robin so a capped department still has some of every line
        const lists = lines.map((ln) => {
            const list = [];
            for (const br of ln.brands) for (const v of ln.variants) for (const sz of ln.sizes) list.push({ ln, br, v, sz });
            return list;
        });
        const dealt = [];
        for (let k = 0; dealt.length < cap && lists.some((l) => k < l.length); k++) {
            for (const l of lists) if (k < l.length && dealt.length < cap) dealt.push(l[k]);
        }
        for (const { ln, br, v, sz } of dealt) {
            // a base starting '~' is only the line's category (left out of the name); '^' goes before the variant
            const b0 = ln.base[0], baseName = ln.base.replace(/^[~^]/, '');
            const name = clean(b0 === '~' ? `${br} ${v} ${sz}` : b0 === '^' ? `${br} ${baseName} ${v} ${sz}` : `${br} ${v} ${baseName} ${sz}`);
            let id = `wm_${dept}_${slug(name)}`;
            while (ids.has(id)) id += '_x';
            ids.add(id);
            const h = hash(name);
            const pal = palette(ln.pal);
            const color = pal[h % pal.length];
            const accent = pal[(h >>> 8) % pal.length] === color ? 0xffffff : pal[(h >>> 8) % pal.length];
            // price: the line's, nudged by the variant / size, to a .x7 / .x8 ending
            const szK = /gallon|family|24|40|150|king|jumbo|1\.75|xl|large|20 lb|12 pack|82|90|5 lb|65|75/i.test(sz + ' ' + v) ? 1.6 : /half|small|6 oz|quart|each|pint|mini|single/i.test(sz + ' ' + v) ? 0.65 : 1;
            let price = ln.price * szK * (0.85 + ((h >>> 16) % 30) / 100);
            price = Math.max(0.25, Math.floor(price) + (price < 1 ? Math.round(price * 100) / 100 - Math.floor(price) : [0.97, 0.98, 0.48, 0.88, 0.47][h % 5]));
            price = Math.round(price * 100) / 100;
            const base = SZ[ln.size] || SZ.box;
            const k = szK > 1 ? 1.25 : szK < 1 ? 0.8 : 1;
            const size = [base[0] * k, base[1] * k, base[2]];
            const p = { id, name, dept, price, shape: ln.shape, size, color, accent, line: baseName };
            if (ln.food) p.food = ln.food;
            out.push(p);
        }
    }
    return out;
}

export const PRODUCTS = makeProducts();
export const PRODUCT_BY_ID = new Map(PRODUCTS.map((p) => [p.id, p]));
export const PRODUCTS_BY_DEPT = Object.fromEntries(Object.keys(DEPTS).map((d) => [d, PRODUCTS.filter((p) => p.dept === d)]));

const HEAL_K = 1;
/** The products you can eat or drink, as drugs.js DRUGS entries (spread into DRUGS there, as the drive-thru's are). */
export const WM_FOODS = Object.fromEntries(PRODUCTS.filter((p) => p.food).map((p) => {
    const f = p.food, d = DEPTS[p.dept].name;
    if (f.alcohol) {
        return [p.id, { name: p.name, method: f.m, doses: f.m === 'shot' ? 8 : 6, color: p.color, alcohol: f.alcohol, liquid: p.color, walmart: true,
            desc: `From Walmart (${d}). $${p.price.toFixed(2)}.`, onset: 1, peak: 1, fade: 1 }];
    }
    return [p.id, { name: p.name, method: f.m, shape: f.s, doses: f.d, color: p.color, food: true, walmart: true, heal: Math.round(f.h * HEAL_K),
        desc: `From Walmart (${d}). $${p.price.toFixed(2)}.` }];
}));

/** Ohio's sales tax (Wood County): groceries are exempt. */
export const WM_TAX = 0.0675;
export function taxable(p) { return !(p.food && !p.food.alcohol); }
/** A basket ([product ids]) rung up: { sub, tax, total }. */
export function ringUp(ids) {
    let sub = 0, tax = 0;
    for (const id of ids) {
        const p = PRODUCT_BY_ID.get(id);
        if (!p) continue;
        sub += p.price;
        if (taxable(p)) tax += p.price * WM_TAX;
    }
    sub = Math.round(sub * 100) / 100;
    tax = Math.round(tax * 100) / 100;
    return { sub, tax, total: Math.round((sub + tax) * 100) / 100 };
}
