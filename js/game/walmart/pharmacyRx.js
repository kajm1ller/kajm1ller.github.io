/** The Walmart Pharmacy's prescriptions (no three.js: drugs.js spreads RX_FOODS into DRUGS; walmartServices.js fills them). */
export const PRESCRIPTIONS = [
    ['rx_ibuprofen', 'Ibuprofen 800 mg', 4.0, 18], ['rx_amoxicillin', 'Amoxicillin 500 mg', 4.0, 10], ['rx_hydrocodone', 'Hydrocodone-APAP 5/325', 12.5, 35],
    ['rx_sertraline', 'Sertraline 50 mg', 4.0, 5], ['rx_lisinopril', 'Lisinopril 10 mg', 4.0, 5], ['rx_prednisone', 'Prednisone 20 mg', 4.0, 12],
    ['rx_cyclobenzaprine', 'Cyclobenzaprine 10 mg', 4.0, 14], ['rx_albuterol', 'Albuterol Inhaler', 25.0, 8], ['rx_metformin', 'Metformin 500 mg', 4.0, 5],
];
export const RX_FOODS = Object.fromEntries(PRESCRIPTIONS.map(([id, name, price, heal]) => [id, {
    name: `Rx: ${name}`, method: 'food', shape: 'pint', doses: 10, color: 0xd9822b, food: true, pharmacy: true, heal,
    desc: `Filled at the Walmart Pharmacy. Copay $${price.toFixed(2)}. Take as directed.` }]));

