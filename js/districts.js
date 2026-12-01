/**
 * One spelling for every district.
 * The school list (UDISE data), the engineer accounts and the old admin list spell six districts differently
 * (THE NILGIRIS / Nilgiris, CHENNAI (EXT. GCC) / Chennai, KANCHEEPURAM / Kanchipuram, KANNIYAKUMARI / Kanyakumari,
 * THOOTHUKKUDI / Thoothukudi, VILLUPURAM / Viluppuram). Matching names as plain text would hide those districts' tickets
 * from their engineer, so everything compares districtKey() and tickets are stored with the account spelling.
 * Keep in step with districtKey() in server/auth.js (tests/district.test.mjs checks they agree).
 */
(function (root) {
  const ACCOUNT_DISTRICTS = [
    'Ariyalur', 'Chengalpattu', 'Chennai', 'Coimbatore', 'Cuddalore', 'Dharmapuri', 'Dindigul', 'Erode', 'Kallakurichi', 'Kanchipuram',
    'Kanyakumari', 'Karur', 'Krishnagiri', 'Madurai', 'Mayiladuthurai', 'Nagapattinam', 'Namakkal', 'Nilgiris', 'Perambalur', 'Pudukkottai',
    'Ramanathapuram', 'Ranipet', 'Salem', 'Sivaganga', 'Tenkasi', 'Thanjavur', 'Theni', 'Thoothukudi', 'Tiruchirappalli', 'Tirunelveli',
    'Tirupathur', 'Tiruppur', 'Tiruvallur', 'Tiruvannamalai', 'Tiruvarur', 'Vellore', 'Viluppuram', 'Virudhunagar'
  ];
  const ALIAS = {
    thenilgiris: 'nilgiris', kancheepuram: 'kanchipuram', kanniyakumari: 'kanyakumari', thoothukkudi: 'thoothukudi',
    villupuram: 'viluppuram', tirupattur: 'tirupathur', tiruchirapalli: 'tiruchirappalli', trichy: 'tiruchirappalli',
    pudukottai: 'pudukkottai', chengalpet: 'chengalpattu', sivagangai: 'sivaganga'
  };
  function districtKey(name) {
    let s = String(name || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z]/g, '');
    s = s.replace(/^thiru/, 'tiru');
    return ALIAS[s] || s;
  }
  const byKey = new Map(ACCOUNT_DISTRICTS.map((n) => [districtKey(n), n]));
  /** The account spelling of a district (unknown names are returned as typed, trimmed). */
  function canonicalDistrict(name) {
    return byKey.get(districtKey(name)) || String(name || '').trim();
  }
  root.ACCOUNT_DISTRICTS = ACCOUNT_DISTRICTS;
  root.districtKey = districtKey;
  root.canonicalDistrict = canonicalDistrict;
})(typeof window !== 'undefined' ? window : globalThis);
