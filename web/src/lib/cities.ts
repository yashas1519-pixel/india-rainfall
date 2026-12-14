// Interim place list (about 60 major Indian cities). Replaced by the sharded GeoNames
// index (places/*.json) once meta.has_places is true.

export interface City {
  name: string;
  state: string;
  lat: number;
  lon: number;
  /** District code (regions/index.json) from the GeoNames point-in-polygon, so the cards show the city's
   *  own district rather than its grid cell's majority district. */
  district?: string;
  alt?: string[];
}

export const CITIES: City[] = [
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lon: 72.8777, district: 'MH-mumbai-suburban', alt: ['Bombay'] },
  { name: 'Delhi', state: 'Delhi', lat: 28.6139, lon: 77.209, district: 'DL-central', alt: ['New Delhi'] },
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lon: 77.5946, district: 'KA-bangalore', alt: ['Bangalore'] },
  { name: 'Hyderabad', state: 'Telangana', lat: 17.385, lon: 78.4867, district: 'TG-hydrabad' },
  { name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lon: 72.5714, district: 'GJ-ahmadabad' },
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lon: 80.2707, district: 'TN-chennai', alt: ['Madras'] },
  { name: 'Kolkata', state: 'West Bengal', lat: 22.5726, lon: 88.3639, district: 'WB-kolkata', alt: ['Calcutta'] },
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lon: 73.8567, district: 'MH-pune', alt: ['Poona'] },
  { name: 'Surat', state: 'Gujarat', lat: 21.1702, lon: 72.8311, district: 'GJ-surat' },
  { name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lon: 75.7873, district: 'RJ-jaipur' },
  { name: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462, district: 'UP-lucknow' },
  { name: 'Kanpur', state: 'Uttar Pradesh', lat: 26.4499, lon: 80.3319, district: 'UP-kanpur-nagar', alt: ['Cawnpore'] },
  { name: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lon: 79.0882, district: 'MH-nagpur' },
  { name: 'Indore', state: 'Madhya Pradesh', lat: 22.7196, lon: 75.8577, district: 'MP-indore' },
  { name: 'Bhopal', state: 'Madhya Pradesh', lat: 23.2599, lon: 77.4126, district: 'MP-bhopal' },
  { name: 'Visakhapatnam', state: 'Andhra Pradesh', lat: 17.6868, lon: 83.2185, district: 'AP-visakhapatnam', alt: ['Vizag'] },
  { name: 'Patna', state: 'Bihar', lat: 25.5941, lon: 85.1376, district: 'BR-patna' },
  { name: 'Vadodara', state: 'Gujarat', lat: 22.3072, lon: 73.1812, district: 'GJ-vadodara', alt: ['Baroda'] },
  { name: 'Ludhiana', state: 'Punjab', lat: 30.901, lon: 75.8573, district: 'PB-ludhiana' },
  { name: 'Agra', state: 'Uttar Pradesh', lat: 27.1767, lon: 78.0081, district: 'UP-agra' },
  { name: 'Nashik', state: 'Maharashtra', lat: 19.9975, lon: 73.7898, district: 'MH-nashik' },
  { name: 'Varanasi', state: 'Uttar Pradesh', lat: 25.3176, lon: 82.9739, district: 'UP-varanasi', alt: ['Benares', 'Kashi'] },
  { name: 'Srinagar', state: 'Jammu and Kashmir', lat: 34.0837, lon: 74.7973, district: 'JK-srinagar' },
  { name: 'Amritsar', state: 'Punjab', lat: 31.634, lon: 74.8723, district: 'PB-amritsar' },
  { name: 'Prayagraj', state: 'Uttar Pradesh', lat: 25.4358, lon: 81.8463, district: 'UP-allahabad', alt: ['Allahabad'] },
  { name: 'Ranchi', state: 'Jharkhand', lat: 23.3441, lon: 85.3096, district: 'JH-ranchi' },
  { name: 'Coimbatore', state: 'Tamil Nadu', lat: 11.0168, lon: 76.9558, district: 'TN-coimbatore' },
  { name: 'Madurai', state: 'Tamil Nadu', lat: 9.9252, lon: 78.1198, district: 'TN-madurai' },
  { name: 'Jodhpur', state: 'Rajasthan', lat: 26.2389, lon: 73.0243, district: 'RJ-jodhpur' },
  { name: 'Raipur', state: 'Chhattisgarh', lat: 21.2514, lon: 81.6296, district: 'CG-raipur' },
  { name: 'Kota', state: 'Rajasthan', lat: 25.2138, lon: 75.8648, district: 'RJ-kota' },
  { name: 'Guwahati', state: 'Assam', lat: 26.1445, lon: 91.7362, district: 'AS-kamrup-metropolitan' },
  { name: 'Chandigarh', state: 'Chandigarh', lat: 30.7333, lon: 76.7794, district: 'CH-chandigarh' },
  { name: 'Thiruvananthapuram', state: 'Kerala', lat: 8.5241, lon: 76.9366, district: 'KL-thiruvananthapuram', alt: ['Trivandrum'] },
  { name: 'Kochi', state: 'Kerala', lat: 9.9312, lon: 76.2673, district: 'KL-ernakulam', alt: ['Cochin', 'Ernakulam'] },
  { name: 'Kozhikode', state: 'Kerala', lat: 11.2588, lon: 75.7804, district: 'KL-kozhikode', alt: ['Calicut'] },
  { name: 'Mysuru', state: 'Karnataka', lat: 12.2958, lon: 76.6394, district: 'KA-mysore', alt: ['Mysore'] },
  { name: 'Mangaluru', state: 'Karnataka', lat: 12.9141, lon: 74.856, district: 'KA-dakshina-kannada', alt: ['Mangalore'] },
  { name: 'Hubballi', state: 'Karnataka', lat: 15.3647, lon: 75.124, district: 'KA-dharwad', alt: ['Hubli'] },
  { name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lon: 80.648, district: 'AP-krishna' },
  { name: 'Tiruchirappalli', state: 'Tamil Nadu', lat: 10.7905, lon: 78.7047, district: 'TN-tiruchirappalli', alt: ['Trichy'] },
  { name: 'Bhubaneswar', state: 'Odisha', lat: 20.2961, lon: 85.8245, district: 'OD-khordha' },
  { name: 'Cuttack', state: 'Odisha', lat: 20.4625, lon: 85.8828, district: 'OD-cuttack' },
  { name: 'Dehradun', state: 'Uttarakhand', lat: 30.3165, lon: 78.0322, district: 'UK-dehradun' },
  { name: 'Shimla', state: 'Himachal Pradesh', lat: 31.1048, lon: 77.1734, district: 'HP-shimla' },
  { name: 'Jammu', state: 'Jammu and Kashmir', lat: 32.7266, lon: 74.857, district: 'JK-jammu' },
  { name: 'Leh', state: 'Ladakh', lat: 34.1526, lon: 77.5771, district: 'LA-leh-ladakh' },
  { name: 'Gangtok', state: 'Sikkim', lat: 27.3389, lon: 88.6065, district: 'SK-east-district' },
  { name: 'Shillong', state: 'Meghalaya', lat: 25.5788, lon: 91.8933, district: 'ML-east-khasi-hills' },
  { name: 'Cherrapunji', state: 'Meghalaya', lat: 25.2702, lon: 91.7323, alt: ['Sohra'] },
  { name: 'Imphal', state: 'Manipur', lat: 24.817, lon: 93.9368, district: 'MN-imphal-east' },
  { name: 'Aizawl', state: 'Mizoram', lat: 23.7271, lon: 92.7176, district: 'MA-aizawl' },
  { name: 'Agartala', state: 'Tripura', lat: 23.8315, lon: 91.2868, district: 'TR-west-tripura' },
  { name: 'Kohima', state: 'Nagaland', lat: 25.6751, lon: 94.1086, district: 'NL-kohima' },
  { name: 'Itanagar', state: 'Arunachal Pradesh', lat: 27.0844, lon: 93.6053, district: 'AR-papum-pare' },
  { name: 'Dibrugarh', state: 'Assam', lat: 27.4728, lon: 94.912, district: 'AS-dibrugarh' },
  { name: 'Siliguri', state: 'West Bengal', lat: 26.7271, lon: 88.3953, district: 'WB-darjiling' },
  { name: 'Panaji', state: 'Goa', lat: 15.4909, lon: 73.8278, district: 'GA-north-goa', alt: ['Panjim', 'Goa'] },
  { name: 'Ratnagiri', state: 'Maharashtra', lat: 16.9902, lon: 73.312, district: 'MH-ratnagiri' },
  { name: 'Mahabaleshwar', state: 'Maharashtra', lat: 17.9307, lon: 73.6477, district: 'MH-satara' },
  { name: 'Udaipur', state: 'Rajasthan', lat: 24.5854, lon: 73.7125, district: 'RJ-udaipur' },
  { name: 'Jaisalmer', state: 'Rajasthan', lat: 26.9157, lon: 70.9083, district: 'RJ-jaisalmer' },
  { name: 'Bikaner', state: 'Rajasthan', lat: 28.0229, lon: 73.3119, district: 'RJ-bikaner' },
  { name: 'Rajkot', state: 'Gujarat', lat: 22.3039, lon: 70.8022, district: 'GJ-rajkot' },
  { name: 'Bhuj', state: 'Gujarat', lat: 23.242, lon: 69.6669, district: 'GJ-kachchh' },
  { name: 'Gwalior', state: 'Madhya Pradesh', lat: 26.2183, lon: 78.1828, district: 'MP-gwalior' },
  { name: 'Jabalpur', state: 'Madhya Pradesh', lat: 23.1815, lon: 79.9864, district: 'MP-jabalpur' },
  { name: 'Gorakhpur', state: 'Uttar Pradesh', lat: 26.7606, lon: 83.3732, district: 'UP-gorakhpur' },
  { name: 'Gaya', state: 'Bihar', lat: 24.7914, lon: 85.0002, district: 'BR-gaya' },
  { name: 'Puducherry', state: 'Puducherry', lat: 11.9416, lon: 79.8083, district: 'PY-puducherry', alt: ['Pondicherry'] },
  { name: 'Port Blair', state: 'Andaman and Nicobar Islands', lat: 11.6234, lon: 92.7265, alt: ['Sri Vijaya Puram'] },
];

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '');

/** Ranked name search: prefix matches first, then word-prefix, then substring. */
export function searchCities(q: string, limit = 8): City[] {
  const n = norm(q).trim();
  if (!n) return [];
  const scored: [number, City][] = [];
  for (const c of CITIES) {
    let best = Infinity;
    for (const name of [c.name, ...(c.alt ?? [])]) {
      const t = norm(name);
      const s = t.startsWith(n) ? 0 : t.split(' ').some((w) => w.startsWith(n)) ? 1 : t.includes(n) ? 2 : Infinity;
      best = Math.min(best, s + (name === c.name ? 0 : 0.5));
    }
    if (best === Infinity && norm(c.state).startsWith(n)) best = 3;
    if (best < Infinity) scored.push([best, c]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, c]) => c);
}

/** City whose coordinates match (to ~100 m), for naming a place restored from the URL. */
export function cityAt(lat: number, lon: number): City | undefined {
  return CITIES.find((c) => Math.abs(c.lat - lat) < 0.001 && Math.abs(c.lon - lon) < 0.001);
}
