// Meadowbrook Dairy: the fixed tables (breeds, products, machines, upgrades, workers, names). Plain data, no three.js,
// shared by the simulation (sim.ts), the 3D farm and the panel. Wire indices: never reorder a list that is sent by index
// (BREEDS, PRODUCTS, MACHINES, UPGRADES, WORKERS are sent by id, so new entries can go anywhere, but ids never change).

/** one farm day is 20 real minutes: a cow needs feeding, water and milking a couple of times an hour of play */
export const DAY_MS = 20 * 60_000
/** a reload or a night away catches up at most this much farm time (cows never come to harm while you are gone) */
export const OFFLINE_CAP_MS = 4 * 3600_000
/** days of pregnancy, and the age (days) a calf becomes an adult that can be bred */
export const GEST_DAYS = 3
export const ADULT_DAYS = 4
/** at most this many animals, whatever the barn (keeps the snapshot small and the herd drawable on a phone) */
export const HERD_MAX = 75

export type BreedId = 'holstein' | 'jersey' | 'brownswiss' | 'guernsey' | 'ayrshire'
export interface Breed {
  id: BreedId; name: string
  /** litres a day at the peak of lactation (before genetics and care) */
  milk: number
  /** butterfat %: richer milk is worth more and makes better butter and cheese */
  fat: number
  price: number
  /** body size (1 = a 1.45 m tall Holstein at the shoulder) */
  size: number
  coat: string; patch: string | null; face: string
  note: string
}
export const BREEDS: Record<BreedId, Breed> = {
  holstein: { id: 'holstein', name: 'Holstein', milk: 32, fat: 3.7, price: 1250, size: 1.05, coat: '#f3f0e8', patch: '#1e1c1b', face: '#f3f0e8', note: 'The big black-and-white milker. The most milk, a little thinner.' },
  jersey: { id: 'jersey', name: 'Jersey', milk: 21, fat: 5.0, price: 1050, size: 0.84, coat: '#b47c46', patch: null, face: '#5e3e26', note: 'Small and gentle, fawn with dark eyes. Rich, golden milk.' },
  brownswiss: { id: 'brownswiss', name: 'Brown Swiss', milk: 27, fat: 4.0, price: 1180, size: 1.08, coat: '#8a7868', patch: null, face: '#cfc4b6', note: 'Calm, sturdy and long-lived. A pale muzzle and fluffy ears.' },
  guernsey: { id: 'guernsey', name: 'Guernsey', milk: 23, fat: 4.6, price: 1100, size: 0.92, coat: '#efe5d2', patch: '#c4823e', face: '#efe5d2', note: 'Golden and white. Creamy milk with a buttery colour.' },
  ayrshire: { id: 'ayrshire', name: 'Ayrshire', milk: 26, fat: 3.95, price: 1120, size: 0.96, coat: '#f1ede4', patch: '#8c3a22', face: '#f1ede4', note: 'Red-brown and white, hardy and lively, happy on any pasture.' },
}
export const BREED_IDS = Object.keys(BREEDS) as BreedId[]

export type ProductId = 'bottle' | 'cream' | 'butter' | 'yogurt' | 'choco' | 'cheese'
export interface Product { id: ProductId; name: string; unit: string; price: number; icon: string }
/** what the dairy makes; prices are per unit at quality 70 on an ordinary market day */
export const PRODUCTS: Record<ProductId, Product> = {
  bottle: { id: 'bottle', name: 'Bottled milk', unit: 'bottle', price: 2.3, icon: '🥛' },
  cream: { id: 'cream', name: 'Cream', unit: 'jar', price: 5.8, icon: '🫙' },
  butter: { id: 'butter', name: 'Butter', unit: 'block', price: 14.5, icon: '🧈' },
  yogurt: { id: 'yogurt', name: 'Yogurt', unit: 'cup', price: 1.5, icon: '🥣' },
  choco: { id: 'choco', name: 'Chocolate milk', unit: 'bottle', price: 3.0, icon: '🍫' },
  cheese: { id: 'cheese', name: 'Cheese', unit: 'wheel', price: 26, icon: '🧀' },
}
export const PRODUCT_IDS = Object.keys(PRODUCTS) as ProductId[]
/** bulk milk sold to the co-op tanker, per litre */
export const MILK_PRICE = 0.85

export type MachineId = ProductId
export interface Machine {
  id: MachineId; name: string; out: ProductId
  /** what one unit takes: litres of milk and/or other products, plus supplies bought for it (bottles, cocoa, cultures) */
  milk: number; from?: { p: ProductId; n: number }; supply: number
  /** seconds per unit, the most units in one batch, and the factory level it needs */
  secs: number; batch: number; factory: number
}
export const MACHINES: Record<MachineId, Machine> = {
  bottle: { id: 'bottle', name: 'Bottling line', out: 'bottle', milk: 1, supply: 0.25, secs: 3, batch: 30, factory: 1 },
  cream: { id: 'cream', name: 'Cream separator', out: 'cream', milk: 4, supply: 0.2, secs: 9, batch: 12, factory: 1 },
  butter: { id: 'butter', name: 'Butter churn', out: 'butter', milk: 0, from: { p: 'cream', n: 2 }, supply: 0.2, secs: 14, batch: 10, factory: 2 },
  yogurt: { id: 'yogurt', name: 'Yogurt vat', out: 'yogurt', milk: 0.5, supply: 0.12, secs: 2, batch: 40, factory: 2 },
  choco: { id: 'choco', name: 'Chocolate mixer', out: 'choco', milk: 1, supply: 0.45, secs: 4, batch: 30, factory: 2 },
  cheese: { id: 'cheese', name: 'Cheese press', out: 'cheese', milk: 10, supply: 0.6, secs: 36, batch: 6, factory: 3 },
}
export const MACHINE_IDS = Object.keys(MACHINES) as MachineId[]

export type UpgradeId = 'barn' | 'feeder' | 'milker' | 'water' | 'tank' | 'factory' | 'store' | 'tractor' | 'truck' | 'land'
export interface Upgrade {
  id: UpgradeId; name: string
  /** one entry per level above 0: cost, the farming level it needs, and what it gives */
  levels: { cost: number; need: number; say: string }[]
  base: string
}
export const UPGRADES: Record<UpgradeId, Upgrade> = {
  barn: { id: 'barn', name: 'Cow barn', base: 'Room for 5 animals', levels: [
    { cost: 6000, need: 2, say: 'A longer barn: room for 15' }, { cost: 22000, need: 5, say: 'A big barn: room for 35' }, { cost: 70000, need: 9, say: 'The grand barn: room for 70' }] },
  feeder: { id: 'feeder', name: 'Automatic feeder', base: 'Hay is carried by hand', levels: [{ cost: 3500, need: 3, say: 'A feed rail keeps the troughs full from the hay barn' }] },
  milker: { id: 'milker', name: 'Milking', base: 'Milking by hand, one cow at a time', levels: [
    { cost: 2200, need: 2, say: 'A milking parlour: milk the whole herd at once' }, { cost: 9500, need: 5, say: 'Milking robots: the cows milk themselves' }] },
  water: { id: 'water', name: 'Water supply', base: 'A hand pump', levels: [{ cost: 1800, need: 2, say: 'A water tower and pipes keep every trough full' }] },
  tank: { id: 'tank', name: 'Milk tank', base: 'A 150 litre cooling tank', levels: [
    { cost: 1500, need: 1, say: 'A 500 litre tank' }, { cost: 6000, need: 4, say: 'A 1500 litre tank' }, { cost: 20000, need: 7, say: 'A 4000 litre silo tank' }] },
  factory: { id: 'factory', name: 'Dairy factory', base: 'No factory yet', levels: [
    { cost: 5000, need: 2, say: 'Bottling line and cream separator' }, { cost: 12000, need: 4, say: 'Butter churn, yogurt vat and chocolate mixer' }, { cost: 30000, need: 7, say: 'Cheese press and a cheese cellar' }] },
  store: { id: 'store', name: 'Cold store', base: 'Shelves for 40 products', levels: [
    { cost: 2500, need: 2, say: 'A cold room: 120 products' }, { cost: 9000, need: 5, say: 'A warehouse: 300 products' }, { cost: 25000, need: 8, say: 'A big warehouse: 800 products' }] },
  tractor: { id: 'tractor', name: 'Tractor and hay wagon', base: 'No tractor', levels: [{ cost: 4500, need: 3, say: 'Bale free hay from the fields every day and unload it by the wagonful' }] },
  truck: { id: 'truck', name: 'Delivery vehicle', base: 'A little van: 30 items', levels: [
    { cost: 7000, need: 4, say: 'A delivery truck: 80 items, quicker rounds' }, { cost: 22000, need: 8, say: 'A lorry: 200 items' }] },
  land: { id: 'land', name: 'Pasture land', base: 'One pasture', levels: [
    { cost: 4000, need: 2, say: 'A second pasture' }, { cost: 10000, need: 4, say: 'A third pasture' }, { cost: 22000, need: 6, say: 'A fourth pasture' }] },
}
export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[]
export const BARN_CAP = [5, 15, 35, 70]
export const TANK_CAP = [150, 500, 1500, 4000]
export const STORE_CAP = [40, 120, 300, 800]
export const VAN_CAP = [30, 80, 200]
/** seconds a delivery round takes (out and back) */
export const VAN_SECS = [90, 70, 70]
/** how many cows one pasture feeds on grass */
export const PASTURE_COWS = 9

export type WorkerId = 'farmhand' | 'cleaner' | 'milker' | 'driver' | 'herdsman'
export interface Worker { id: WorkerId; name: string; job: string; wage: number; need: number; does: string }
export const WORKERS: Record<WorkerId, Worker> = {
  farmhand: { id: 'farmhand', name: 'Tess', job: 'Farmhand', wage: 35, need: 2, does: 'Keeps the feed and water troughs full from the hay barn' },
  cleaner: { id: 'cleaner', name: 'Owen', job: 'Stable hand', wage: 30, need: 2, does: 'Mucks out the stalls before they get dirty' },
  milker: { id: 'milker', name: 'Mira', job: 'Milker', wage: 45, need: 3, does: 'Runs the milking parlour twice a day (needs a parlour)' },
  driver: { id: 'driver', name: 'Joss', job: 'Driver', wage: 40, need: 4, does: 'Takes the loaded van out and sells to the co-op when the tank is nearly full' },
  herdsman: { id: 'herdsman', name: 'Ada', job: 'Herdsman', wage: 50, need: 6, does: 'Breeds cows that are ready and calls the vet for any who feel unwell' },
}
export const WORKER_IDS = Object.keys(WORKERS) as WorkerId[]

/** prices of things the farm buys */
export const COST = { hay: 4, aiFee: 80, vetCall: 60, vetPerCow: 30, waterPower: 3, robotPower: 6, tractorFuel: 10 }
/** hay bales a cow eats in a farm day if it has no grass; a calf eats a quarter */
export const HAY_PER_DAY = 2

export const COW_NAMES = ['Daisy', 'Clementine', 'Buttercup', 'Rosie', 'Mabel', 'Hazel', 'Willow', 'Poppy', 'Bluebell', 'Marigold', 'Clover', 'Honey', 'Maple', 'Pearl', 'Ginger',
  'Primrose', 'Nutmeg', 'Dottie', 'Bramble', 'Juniper', 'Peony', 'Saffron', 'Tilly', 'Bonnie', 'Lottie', 'Fern', 'Olive', 'Sorrel', 'Magnolia', 'Elsie', 'Wren', 'Biscuit',
  'Caramel', 'Pudding', 'Snowdrop', 'Thistle', 'Ivy', 'Daphne', 'Freya', 'Matilda', 'Annie', 'Florence', 'Hettie', 'Nell', 'Lavender', 'Cocoa', 'Muffin', 'Truffle', 'Tansy', 'Violet']
export const BULL_NAMES = ['Barley', 'Oscar', 'Bertie', 'Rufus', 'Hamish', 'Monty', 'Ferdinand', 'Alfie', 'Bruno', 'Teddy', 'Digby', 'Archie', 'Basil', 'Wilbur', 'Hugo']

/** customers who place orders (the village's own people and places) */
export const CUSTOMERS = ["Rosa's café", 'Lindenbrook bakery', 'Elder Hale', 'The village school', 'Tobi', 'Long Mere camp', 'Palm Cove tiki bar', 'Alpenrose chalets', 'The observatory', 'Old Wren', 'The market stall', 'Harbourlight deli']
export const CONTRACTORS = ['Lindenbrook Co-op', 'Valley Creamery', 'Harbourlight Grocers', 'Mere Hotel', 'Alpenrose Inn']

export interface Achievement { id: string; name: string; note: string }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-cow', name: 'First moo', note: 'Buy your first cow' },
  { id: 'herd-5', name: 'A little herd', note: 'Keep 5 animals' },
  { id: 'herd-15', name: 'Growing herd', note: 'Keep 15 animals' },
  { id: 'herd-35', name: 'Proper dairy', note: 'Keep 35 animals' },
  { id: 'herd-70', name: 'Grand herd', note: 'Keep 70 animals' },
  { id: 'milk-1', name: 'First pail', note: 'Collect your first milk' },
  { id: 'milk-1000', name: 'A thousand litres', note: 'Collect 1000 litres' },
  { id: 'milk-10000', name: 'Rivers of milk', note: 'Collect 10 000 litres' },
  { id: 'calf-1', name: 'New arrival', note: 'A calf is born' },
  { id: 'calf-10', name: 'Nursery', note: '10 calves born' },
  { id: 'breeds-5', name: 'Five breeds', note: 'Own all five breeds at once' },
  { id: 'cheese', name: 'Cheesemaker', note: 'Make a wheel of cheese' },
  { id: 'butter', name: 'Butter fingers', note: 'Churn butter' },
  { id: 'order-1', name: 'At your service', note: 'Deliver a customer order' },
  { id: 'order-25', name: 'Trusted supplier', note: 'Deliver 25 orders' },
  { id: 'contract', name: 'Wholesale', note: 'Finish a wholesale contract' },
  { id: 'rev-10k', name: 'Ten thousand', note: 'Earn 10 000 coins in sales' },
  { id: 'rev-100k', name: 'Dairy baron', note: 'Earn 100 000 coins in sales' },
  { id: 'staff-3', name: 'A team', note: 'Employ three workers' },
  { id: 'pets-100', name: 'Gentle hands', note: 'Pet the cows 100 times' },
  { id: 'robots', name: 'Future farm', note: 'Install milking robots' },
  { id: 'factory-3', name: 'Full creamery', note: 'Build the whole dairy factory' },
]
