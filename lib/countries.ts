// Countries for the Flags emoji pack and for suggestions while typing (lib/country-suggest.ts): all 54 African countries first, then
// the places our members write about most. [ISO 3166 two-letter code, three-letter code, name, other names people type].
export type Country = { code: string; code3: string; name: string; aka: string[] };

const ROWS: [string, string, string, string[]?][] = [
  // Africa
  ["NG", "NGA", "Nigeria", ["Naija", "9ja"]], ["GH", "GHA", "Ghana"], ["KE", "KEN", "Kenya"], ["ZA", "ZAF", "South Africa", ["SA", "Mzansi"]], ["EG", "EGY", "Egypt"],
  ["DZ", "DZA", "Algeria"], ["AO", "AGO", "Angola"], ["BJ", "BEN", "Benin"], ["BW", "BWA", "Botswana"], ["BF", "BFA", "Burkina Faso"], ["BI", "BDI", "Burundi"],
  ["CV", "CPV", "Cape Verde", ["Cabo Verde"]], ["CM", "CMR", "Cameroon"], ["CF", "CAF", "Central African Republic"], ["TD", "TCD", "Chad"], ["KM", "COM", "Comoros"],
  ["CG", "COG", "Congo", ["Republic of the Congo", "Congo-Brazzaville"]], ["CD", "COD", "DR Congo", ["Democratic Republic of the Congo", "DRC", "Congo-Kinshasa"]],
  ["CI", "CIV", "Côte d'Ivoire", ["Ivory Coast", "Cote d'Ivoire"]], ["DJ", "DJI", "Djibouti"], ["GQ", "GNQ", "Equatorial Guinea"], ["ER", "ERI", "Eritrea"],
  ["SZ", "SWZ", "Eswatini", ["Swaziland"]], ["ET", "ETH", "Ethiopia"], ["GA", "GAB", "Gabon"], ["GM", "GMB", "Gambia", ["The Gambia"]], ["GN", "GIN", "Guinea"],
  ["GW", "GNB", "Guinea-Bissau"], ["LS", "LSO", "Lesotho"], ["LR", "LBR", "Liberia"], ["LY", "LBY", "Libya"], ["MG", "MDG", "Madagascar"], ["MW", "MWI", "Malawi"],
  ["ML", "MLI", "Mali"], ["MR", "MRT", "Mauritania"], ["MU", "MUS", "Mauritius"], ["MA", "MAR", "Morocco"], ["MZ", "MOZ", "Mozambique"], ["NA", "NAM", "Namibia"],
  ["NE", "NER", "Niger"], ["RW", "RWA", "Rwanda"], ["ST", "STP", "São Tomé and Príncipe", ["Sao Tome and Principe"]], ["SN", "SEN", "Senegal"], ["SC", "SYC", "Seychelles"],
  ["SL", "SLE", "Sierra Leone"], ["SO", "SOM", "Somalia"], ["SS", "SSD", "South Sudan"], ["SD", "SDN", "Sudan"], ["TZ", "TZA", "Tanzania"], ["TG", "TGO", "Togo"],
  ["TN", "TUN", "Tunisia"], ["UG", "UGA", "Uganda"], ["ZM", "ZMB", "Zambia"], ["ZW", "ZWE", "Zimbabwe"],
  // The rest of the world
  ["GB", "GBR", "United Kingdom", ["UK", "Britain", "England"]], ["US", "USA", "United States", ["USA", "America"]], ["CA", "CAN", "Canada"], ["IE", "IRL", "Ireland"],
  ["FR", "FRA", "France"], ["DE", "DEU", "Germany"], ["NL", "NLD", "Netherlands", ["Holland"]], ["BE", "BEL", "Belgium"], ["ES", "ESP", "Spain"], ["PT", "PRT", "Portugal"],
  ["IT", "ITA", "Italy"], ["CH", "CHE", "Switzerland"], ["SE", "SWE", "Sweden"], ["NO", "NOR", "Norway"], ["DK", "DNK", "Denmark"], ["FI", "FIN", "Finland"],
  ["PL", "POL", "Poland"], ["TR", "TUR", "Turkey", ["Türkiye"]], ["RU", "RUS", "Russia"], ["UA", "UKR", "Ukraine"], ["AE", "ARE", "United Arab Emirates", ["UAE", "Dubai"]],
  ["SA", "SAU", "Saudi Arabia"], ["QA", "QAT", "Qatar"], ["IL", "ISR", "Israel"], ["IN", "IND", "India"], ["PK", "PAK", "Pakistan"], ["CN", "CHN", "China"],
  ["JP", "JPN", "Japan"], ["KR", "KOR", "South Korea", ["Korea"]], ["SG", "SGP", "Singapore"], ["MY", "MYS", "Malaysia"], ["ID", "IDN", "Indonesia"],
  ["PH", "PHL", "Philippines"], ["AU", "AUS", "Australia"], ["NZ", "NZL", "New Zealand"], ["BR", "BRA", "Brazil"], ["MX", "MEX", "Mexico"], ["AR", "ARG", "Argentina"],
  ["CO", "COL", "Colombia"], ["JM", "JAM", "Jamaica"], ["TT", "TTO", "Trinidad and Tobago"], ["BB", "BRB", "Barbados"], ["HT", "HTI", "Haiti"], ["CU", "CUB", "Cuba"],
];

// The 54 African countries (the first rows above).
export const AFRICAN_CODES: ReadonlySet<string> = new Set(ROWS.slice(0, ROWS.findIndex((r) => r[0] === "GB")).map((r) => r[0]));
export const COUNTRIES: Country[] = ROWS.map(([code, code3, name, aka]) => ({ code, code3, name, aka: aka ?? [] }));
// Every other country and territory, for places only (Your place, events, jobs, communities; owner, 31 Dec 2026: "country, state and city
// filter works worldwide"). Kept out of COUNTRIES so the flags pack and the suggestions while typing stay as they were (names like Jordan
// or Georgia would match people). ALL_COUNTRIES: Africa first, then the rest of the world A to Z.
const MORE_ROWS: [string, string, string][] = [
  ["AF", "AFG", "Afghanistan"], ["AX", "ALA", "Åland Islands"], ["AL", "ALB", "Albania"], ["AS", "ASM", "American Samoa"], ["AD", "AND", "Andorra"],
  ["AI", "AIA", "Anguilla"], ["AG", "ATG", "Antigua and Barbuda"], ["AM", "ARM", "Armenia"], ["AW", "ABW", "Aruba"], ["AT", "AUT", "Austria"],
  ["AZ", "AZE", "Azerbaijan"], ["BS", "BHS", "Bahamas"], ["BH", "BHR", "Bahrain"], ["BD", "BGD", "Bangladesh"], ["BY", "BLR", "Belarus"],
  ["BZ", "BLZ", "Belize"], ["BM", "BMU", "Bermuda"], ["BT", "BTN", "Bhutan"], ["BO", "BOL", "Bolivia"], ["BA", "BIH", "Bosnia and Herzegovina"],
  ["VG", "VGB", "British Virgin Islands"], ["BN", "BRN", "Brunei"], ["BG", "BGR", "Bulgaria"], ["KH", "KHM", "Cambodia"],
  ["BQ", "BES", "Caribbean Netherlands"], ["KY", "CYM", "Cayman Islands"], ["CL", "CHL", "Chile"], ["CK", "COK", "Cook Islands"],
  ["CR", "CRI", "Costa Rica"], ["HR", "HRV", "Croatia"], ["CW", "CUW", "Curaçao"], ["CY", "CYP", "Cyprus"], ["CZ", "CZE", "Czechia"],
  ["DM", "DMA", "Dominica"], ["DO", "DOM", "Dominican Republic"], ["EC", "ECU", "Ecuador"], ["SV", "SLV", "El Salvador"], ["EE", "EST", "Estonia"],
  ["FK", "FLK", "Falkland Islands"], ["FO", "FRO", "Faroe Islands"], ["FJ", "FJI", "Fiji"], ["GF", "GUF", "French Guiana"],
  ["PF", "PYF", "French Polynesia"], ["GE", "GEO", "Georgia"], ["GI", "GIB", "Gibraltar"], ["GR", "GRC", "Greece"], ["GL", "GRL", "Greenland"],
  ["GD", "GRD", "Grenada"], ["GP", "GLP", "Guadeloupe"], ["GU", "GUM", "Guam"], ["GT", "GTM", "Guatemala"], ["GG", "GGY", "Guernsey"],
  ["GY", "GUY", "Guyana"], ["HN", "HND", "Honduras"], ["HK", "HKG", "Hong Kong SAR China"], ["HU", "HUN", "Hungary"], ["IS", "ISL", "Iceland"],
  ["IR", "IRN", "Iran"], ["IQ", "IRQ", "Iraq"], ["IM", "IMN", "Isle of Man"], ["JE", "JEY", "Jersey"], ["JO", "JOR", "Jordan"],
  ["KZ", "KAZ", "Kazakhstan"], ["KI", "KIR", "Kiribati"], ["KW", "KWT", "Kuwait"], ["KG", "KGZ", "Kyrgyzstan"], ["LA", "LAO", "Laos"],
  ["LV", "LVA", "Latvia"], ["LB", "LBN", "Lebanon"], ["LI", "LIE", "Liechtenstein"], ["LT", "LTU", "Lithuania"], ["LU", "LUX", "Luxembourg"],
  ["MO", "MAC", "Macao SAR China"], ["MV", "MDV", "Maldives"], ["MT", "MLT", "Malta"], ["MH", "MHL", "Marshall Islands"],
  ["MQ", "MTQ", "Martinique"], ["YT", "MYT", "Mayotte"], ["FM", "FSM", "Micronesia"], ["MD", "MDA", "Moldova"], ["MC", "MCO", "Monaco"],
  ["MN", "MNG", "Mongolia"], ["ME", "MNE", "Montenegro"], ["MS", "MSR", "Montserrat"], ["MM", "MMR", "Myanmar (Burma)"], ["NR", "NRU", "Nauru"],
  ["NP", "NPL", "Nepal"], ["NC", "NCL", "New Caledonia"], ["NI", "NIC", "Nicaragua"], ["NU", "NIU", "Niue"], ["KP", "PRK", "North Korea"],
  ["MK", "MKD", "North Macedonia"], ["MP", "MNP", "Northern Mariana Islands"], ["OM", "OMN", "Oman"], ["PW", "PLW", "Palau"],
  ["PS", "PSE", "Palestinian Territories"], ["PA", "PAN", "Panama"], ["PG", "PNG", "Papua New Guinea"], ["PY", "PRY", "Paraguay"],
  ["PE", "PER", "Peru"], ["PR", "PRI", "Puerto Rico"], ["RE", "REU", "Réunion"], ["RO", "ROU", "Romania"], ["WS", "WSM", "Samoa"],
  ["SM", "SMR", "San Marino"], ["RS", "SRB", "Serbia"], ["SX", "SXM", "Sint Maarten"], ["SK", "SVK", "Slovakia"], ["SI", "SVN", "Slovenia"],
  ["SB", "SLB", "Solomon Islands"], ["LK", "LKA", "Sri Lanka"], ["BL", "BLM", "St. Barthélemy"], ["SH", "SHN", "St. Helena"],
  ["KN", "KNA", "St. Kitts and Nevis"], ["LC", "LCA", "St. Lucia"], ["MF", "MAF", "St. Martin"], ["PM", "SPM", "St. Pierre and Miquelon"],
  ["VC", "VCT", "St. Vincent and Grenadines"], ["SR", "SUR", "Suriname"], ["SY", "SYR", "Syria"], ["TW", "TWN", "Taiwan"], ["TJ", "TJK", "Tajikistan"],
  ["TH", "THA", "Thailand"], ["TL", "TLS", "Timor-Leste"], ["TK", "TKL", "Tokelau"], ["TO", "TON", "Tonga"], ["TM", "TKM", "Turkmenistan"],
  ["TC", "TCA", "Turks and Caicos Islands"], ["TV", "TUV", "Tuvalu"], ["VI", "VIR", "U.S. Virgin Islands"], ["UY", "URY", "Uruguay"],
  ["UZ", "UZB", "Uzbekistan"], ["VU", "VUT", "Vanuatu"], ["VA", "VAT", "Vatican City"], ["VE", "VEN", "Venezuela"], ["VN", "VNM", "Vietnam"],
  ["WF", "WLF", "Wallis and Futuna"], ["EH", "ESH", "Western Sahara"], ["YE", "YEM", "Yemen"],
];
export const ALL_COUNTRIES: Country[] = [
  ...COUNTRIES.slice(0, AFRICAN_CODES.size),
  ...[...COUNTRIES.slice(AFRICAN_CODES.size), ...MORE_ROWS.map(([code, code3, name]) => ({ code, code3, name, aka: [] }))].sort((a, b) => a.name.localeCompare(b.name)),
];

// A flag is two "regional indicator" letters; Noto Color Emoji draws them on every device (Windows shows only the letters otherwise).
export const flagOf = (code: string) => String.fromCodePoint(...code.toUpperCase().split("").map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
export const flagCode = (code: string) => `:x-flag-${code.toLowerCase()}:`;

// The country outlines among our drawings (lib/africa-drawings.ts), as emoji codes.
export const COUNTRY_MAPS: Record<string, string> = { NG: ":x-nigeria:", GH: ":x-ghana:", KE: ":x-kenya:", ZA: ":x-south-africa:", EG: ":x-egypt:" };
