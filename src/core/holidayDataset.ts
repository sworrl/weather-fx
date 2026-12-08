// SPDX-License-Identifier: AGPL-3.0-only

export type SpecialEventId =
  | 'newyear'
  | 'mlk_day'
  | 'inauguration_day'
  | 'presidents_day'
  | 'memorial_day'
  | 'juneteenth'
  | 'july4'
  | 'labor_day'
  | 'columbus_indigenous_day'
  | 'veterans_day'
  | 'thanksgiving'
  | 'christmas'
  | 'groundhog_day'
  | 'valentine'
  | 'stpatricks'
  | 'vernal_equinox'
  | 'april_fools'
  | 'earth_day'
  | 'arbor_day'
  | 'cinco_de_mayo'
  | 'mothers_day'
  | 'flag_day'
  | 'fathers_day'
  | 'summer_solstice'
  | 'autumnal_equinox'
  | 'halloween'
  | 'election_day'
  | 'black_friday'
  | 'winter_solstice'
  | 'christmas_eve'
  | 'kwanzaa'
  | 'new_years_eve'
  | 'lunar'
  | 'epiphany'
  | 'orthodox_christmas'
  | 'maha_shivaratri'
  | 'holi'
  | 'nowruz'
  | 'good_friday'
  | 'easter'
  | 'passover'
  | 'vesak'
  | 'ramadan'
  | 'eid_al_fitr'
  | 'eid_al_adha'
  | 'rosh_hashanah'
  | 'yom_kippur'
  | 'diwali'
  | 'dia_de_los_muertos'
  | 'hanukkah'
  | 'australia_day'
  | 'intl_womens_day'
  | 'anzac_day'
  | 'may_day'
  | 'canada_day'
  | 'bastille_day'
  | 'guy_fawkes_night'
  | 'remembrance_day'
  | 'human_rights_day'
  | 'boxing_day';

export type HolidayCategory =
  | 'us_federal'
  | 'cultural_seasonal'
  | 'world_religious'
  | 'international';

export type HolidayRuleType =
  | 'fixed'
  | 'floating'
  | 'quadrennial'
  | 'astronomical'
  | 'lunisolar'
  | 'hebrew'
  | 'lunar';

export type HolidayMotifKind =
  | 'menorah'
  | 'tree_star'
  | 'firework_burst'
  | 'lantern'
  | 'heart'
  | 'clover'
  | 'pumpkin'
  | 'autumn_leaf'
  | 'patriotic_star'
  | 'olive_dove'
  | 'sun_equinox'
  | 'solstice_rays'
  | 'crescent_star'
  | 'diya_lamp'
  | 'lotus_blossom'
  | 'marigold_petal'
  | 'holi_powder'
  | 'spring_blossom'
  | 'kinara'
  | 'poppy_wreath'
  | 'maple_leaf'
  | 'tricolor_spark'
  | 'bonfire_ember'
  | 'earth_leaf'
  | 'crown_star'
  | 'candle_flame';

export interface HolidayDefinition {
  id: SpecialEventId;
  name: string;
  shortLabel: string;
  category: HolidayCategory;
  traditionOrRegion: string;
  dateRule: string;
  ruleType: HolidayRuleType;
  established?: string | undefined;
  history: string;
  motif: HolidayMotifKind;
  accent: string;
  accentSoft: string;
  glow: string;
  sparkRgb: readonly [string, string, string];
  fireworks?: boolean | undefined;
  wintryBoost?: number | undefined;
}

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

export interface HolidayOccurrence {
  holiday: HolidayDefinition;
  start: CalendarDate;
  end: CalendarDate;
}

export const HOLIDAY_CATEGORY_LABELS: Record<HolidayCategory, string> = {
  us_federal: 'U.S. Federal',
  cultural_seasonal: 'Cultural & Seasonal',
  world_religious: 'World Religious & Cultural',
  international: 'International & National',
};

export const HOLIDAY_DATASET: readonly HolidayDefinition[] = [
  // ── 1. U.S. Federal Holidays (12) ─────────────────────────────────────────
  {
    id: 'newyear',
    name: "New Year's Day",
    shortLabel: 'New Year',
    category: 'us_federal',
    traditionOrRegion: 'United States / Global',
    dateRule: 'Jan 1',
    ruleType: 'fixed',
    established: '1870',
    history:
      'Marks the start of the Gregorian calendar year. Rooted in ancient Roman celebrations of Janus, the two-faced god of beginnings and transitions; adopted by the U.S. as one of its first four federal holidays.',
    motif: 'firework_burst',
    accent: '#fde68a',
    accentSoft: 'rgba(253, 230, 138, 0.24)',
    glow: 'rgba(248, 250, 252, 0.42)',
    sparkRgb: ['253,230,138', '248,250,252', '212,167,70'],
    fireworks: true,
    wintryBoost: 0.28,
  },
  {
    id: 'mlk_day',
    name: 'Martin Luther King Jr. Day',
    shortLabel: 'MLK Day',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: '3rd Monday of Jan',
    ruleType: 'floating',
    established: '1983',
    history:
      'Honors civil rights leader Dr. Martin Luther King Jr. (born Jan 15, 1929). Signed into law by President Ronald Reagan in 1983 and first observed in 1986; designated a national Day of Service in 1994.',
    motif: 'olive_dove',
    accent: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.22)',
    glow: 'rgba(248, 250, 252, 0.34)',
    sparkRgb: ['251,191,36', '248,250,252', '96,165,250'],
  },
  {
    id: 'inauguration_day',
    name: 'Inauguration Day',
    shortLabel: 'Inauguration',
    category: 'us_federal',
    traditionOrRegion: 'United States (D.C. Metro)',
    dateRule: 'Jan 20 (every 4 years; Jan 21 if Sun)',
    ruleType: 'quadrennial',
    established: '1937 (20th Amend.)',
    history:
      'Marks the swearing-in of the U.S. President and Vice President. Federal holiday only for employees in the Washington, D.C. metro area. Moves to Jan 21 if Jan 20 falls on a Sunday.',
    motif: 'patriotic_star',
    accent: '#93c5fd',
    accentSoft: 'rgba(147, 197, 253, 0.22)',
    glow: 'rgba(226, 232, 240, 0.34)',
    sparkRgb: ['147,197,253', '248,250,252', '248,113,113'],
  },
  {
    id: 'presidents_day',
    name: "Washington's Birthday (Presidents' Day)",
    shortLabel: "Presidents' Day",
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: '3rd Monday of Feb',
    ruleType: 'floating',
    established: '1879',
    history:
      "Originally celebrated on Feb 22 to honor George Washington. Shifted to the 3rd Monday in February by the Uniform Monday Holiday Act of 1968; popularly observed as Presidents' Day to also honor Abraham Lincoln.",
    motif: 'patriotic_star',
    accent: '#60a5fa',
    accentSoft: 'rgba(96, 165, 250, 0.22)',
    glow: 'rgba(248, 113, 113, 0.32)',
    sparkRgb: ['96,165,250', '248,250,252', '248,113,113'],
  },
  {
    id: 'memorial_day',
    name: 'Memorial Day',
    shortLabel: 'Memorial Day',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: 'Last Monday of May',
    ruleType: 'floating',
    established: '1968 (federal)',
    history:
      'Honors U.S. military personnel who died in active service. Originated as "Decoration Day" in 1868 after the Civil War to decorate soldiers\' graves; expanded after WWI and moved to a Monday in 1971.',
    motif: 'poppy_wreath',
    accent: '#f87171',
    accentSoft: 'rgba(248, 113, 113, 0.22)',
    glow: 'rgba(96, 165, 250, 0.34)',
    sparkRgb: ['248,113,113', '248,250,252', '96,165,250'],
  },
  {
    id: 'juneteenth',
    name: 'Juneteenth National Independence Day',
    shortLabel: 'Juneteenth',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: 'June 19',
    ruleType: 'fixed',
    established: '2021',
    history:
      'Commemorates June 19, 1865, when Union General Gordon Granger arrived in Galveston, Texas, announcing the emancipation of the last enslaved people in the Confederacy, two and a half years after the Emancipation Proclamation.',
    motif: 'patriotic_star',
    accent: '#ef4444',
    accentSoft: 'rgba(239, 68, 68, 0.24)',
    glow: 'rgba(251, 191, 36, 0.36)',
    sparkRgb: ['239,68,68', '251,191,36', '34,197,94'],
  },
  {
    id: 'july4',
    name: 'Independence Day',
    shortLabel: 'July 4th',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: 'July 4',
    ruleType: 'fixed',
    established: '1870 / 1938',
    history:
      "Celebrates the Continental Congress's adoption of the Declaration of Independence on July 4, 1776, formally separating the 13 American colonies from Great Britain.",
    motif: 'firework_burst',
    accent: '#60a5fa',
    accentSoft: 'rgba(96, 165, 250, 0.24)',
    glow: 'rgba(239, 68, 68, 0.36)',
    sparkRgb: ['96,165,250', '248,250,252', '248,113,113'],
    fireworks: true,
  },
  {
    id: 'labor_day',
    name: 'Labor Day',
    shortLabel: 'Labor Day',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: '1st Monday of Sep',
    ruleType: 'floating',
    established: '1894',
    history:
      "Honors the American labor movement and workers' contributions. Signed into law by President Grover Cleveland in 1894 following the Pullman Strike and years of labor activism for the 8-hour workday.",
    motif: 'patriotic_star',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    glow: 'rgba(245, 158, 11, 0.34)',
    sparkRgb: ['56,189,248', '245,158,11', '248,250,252'],
  },
  {
    id: 'columbus_indigenous_day',
    name: "Columbus Day / Indigenous Peoples' Day",
    shortLabel: 'Indigenous Day',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: '2nd Monday of Oct',
    ruleType: 'floating',
    established: '1937 / 1968',
    history:
      "Federally commemorates Christopher Columbus's 1492 arrival in the Americas. Many U.S. states and cities now officially observe or co-observe it as Indigenous Peoples' Day to honor Native American heritage.",
    motif: 'autumn_leaf',
    accent: '#f59e0b',
    accentSoft: 'rgba(245, 158, 11, 0.22)',
    glow: 'rgba(217, 119, 6, 0.34)',
    sparkRgb: ['245,158,11', '217,119,6', '253,230,138'],
  },
  {
    id: 'veterans_day',
    name: 'Veterans Day',
    shortLabel: 'Veterans Day',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: 'Nov 11',
    ruleType: 'fixed',
    established: '1938',
    history:
      'Honors all U.S. military veterans. Originated as Armistice Day to mark the end of WWI hostilities at the 11th hour of the 11th day of the 11th month in 1918; renamed Veterans Day in 1954 to include all wars.',
    motif: 'poppy_wreath',
    accent: '#ef4444',
    accentSoft: 'rgba(239, 68, 68, 0.22)',
    glow: 'rgba(253, 230, 138, 0.34)',
    sparkRgb: ['239,68,68', '248,250,252', '59,130,246'],
  },
  {
    id: 'thanksgiving',
    name: 'Thanksgiving Day',
    shortLabel: 'Thanksgiving',
    category: 'us_federal',
    traditionOrRegion: 'United States',
    dateRule: '4th Thursday of Nov',
    ruleType: 'floating',
    established: '1870 / 1941',
    history:
      'Rooted in the 1621 Plymouth harvest feast shared by Pilgrims and the Wampanoag people. Proclaimed a national holiday by Abraham Lincoln in 1863; fixed to the 4th Thursday of November by Congress in 1941.',
    motif: 'autumn_leaf',
    accent: '#f59e0b',
    accentSoft: 'rgba(245, 158, 11, 0.24)',
    glow: 'rgba(217, 119, 6, 0.38)',
    sparkRgb: ['245,158,11', '217,119,6', '253,230,138'],
  },
  {
    id: 'christmas',
    name: 'Christmas Day',
    shortLabel: 'Christmas',
    category: 'us_federal',
    traditionOrRegion: 'United States / Christian / Cultural',
    dateRule: 'Dec 25',
    ruleType: 'fixed',
    established: '1870',
    history:
      "Commemorates the birth of Jesus Christ; also widely celebrated as a secular cultural holiday. Established as a federal holiday in 1870 alongside New Year's, Independence Day, and Thanksgiving.",
    motif: 'tree_star',
    accent: '#e11d48',
    accentSoft: 'rgba(52, 211, 153, 0.24)',
    glow: 'rgba(251, 191, 36, 0.42)',
    sparkRgb: ['251,191,36', '52,211,153', '244,63,94'],
    wintryBoost: 0.42,
  },

  // ── 2. Major Cultural, Seasonal & Secular Observances (20) ────────────────
  {
    id: 'groundhog_day',
    name: 'Groundhog Day',
    shortLabel: 'Groundhog',
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States / Canada',
    dateRule: 'Feb 2',
    ruleType: 'fixed',
    history:
      'Derived from the Pennsylvania Dutch superstition rooted in Christian Candlemas: if a groundhog sees its shadow on Feb 2, six more weeks of winter follow.',
    motif: 'sun_equinox',
    accent: '#d97706',
    accentSoft: 'rgba(217, 119, 6, 0.22)',
    glow: 'rgba(253, 230, 138, 0.34)',
    sparkRgb: ['217,119,6', '253,230,138', '186,230,253'],
  },
  {
    id: 'valentine',
    name: "Valentine's Day",
    shortLabel: "Valentine's",
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Cultural',
    dateRule: 'Feb 14',
    ruleType: 'fixed',
    history:
      'Originated as a Christian feast day honoring early martyr Saint Valentine; became associated with romantic love in 14th-century England through courtly love traditions (popularized by Geoffrey Chaucer).',
    motif: 'heart',
    accent: '#fb7185',
    accentSoft: 'rgba(251, 113, 133, 0.22)',
    glow: 'rgba(253, 230, 138, 0.36)',
    sparkRgb: ['251,113,133', '244,114,182', '253,230,138'],
  },
  {
    id: 'stpatricks',
    name: "St. Patrick's Day",
    shortLabel: "St. Patrick's",
    category: 'cultural_seasonal',
    traditionOrRegion: 'Ireland / Global',
    dateRule: 'Mar 17',
    ruleType: 'fixed',
    history:
      'Commemorates Saint Patrick, the 5th-century patron saint of Ireland who brought Christianity to the island. Evolved into a global celebration of Irish culture.',
    motif: 'clover',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.24)',
    glow: 'rgba(212, 167, 70, 0.38)',
    sparkRgb: ['52,211,153', '16,185,129', '212,167,70'],
  },
  {
    id: 'vernal_equinox',
    name: 'Vernal (Spring) Equinox',
    shortLabel: 'Spring Equinox',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Astronomical',
    dateRule: 'Mar 19-21',
    ruleType: 'astronomical',
    history:
      'Marks the moment the Sun crosses the celestial equator northward, resulting in nearly equal day and night. Celebrated globally as the start of spring.',
    motif: 'sun_equinox',
    accent: '#fde047',
    accentSoft: 'rgba(134, 239, 172, 0.22)',
    glow: 'rgba(253, 224, 71, 0.36)',
    sparkRgb: ['253,224,71', '134,239,172', '249,168,212'],
  },
  {
    id: 'april_fools',
    name: "April Fools' Day",
    shortLabel: "April Fools'",
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Cultural',
    dateRule: 'Apr 1',
    ruleType: 'fixed',
    history:
      "Traditional day of practical jokes. Origins are debated, often linked to the 16th-century switch from the Julian to the Gregorian calendar in France, where those who still celebrated New Year's in late March/April were mocked.",
    motif: 'crown_star',
    accent: '#a78bfa',
    accentSoft: 'rgba(167, 139, 250, 0.24)',
    glow: 'rgba(251, 191, 36, 0.36)',
    sparkRgb: ['167,139,250', '251,191,36', '56,189,248'],
  },
  {
    id: 'earth_day',
    name: 'Earth Day',
    shortLabel: 'Earth Day',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Environmental',
    dateRule: 'Apr 22',
    ruleType: 'fixed',
    established: '1970',
    history:
      'Founded in 1970 by U.S. Senator Gaylord Nelson and activist Denis Hayes to promote environmental protection; led directly to the creation of the U.S. EPA.',
    motif: 'earth_leaf',
    accent: '#22c55e',
    accentSoft: 'rgba(34, 197, 94, 0.24)',
    glow: 'rgba(56, 189, 248, 0.36)',
    sparkRgb: ['34,197,94', '56,189,248', '134,239,172'],
  },
  {
    id: 'arbor_day',
    name: 'Arbor Day',
    shortLabel: 'Arbor Day',
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States',
    dateRule: 'Last Friday of Apr (US)',
    ruleType: 'floating',
    established: '1872',
    history:
      'Founded in 1872 in Nebraska by J. Sterling Morton to encourage tree planting and reforestation.',
    motif: 'earth_leaf',
    accent: '#10b981',
    accentSoft: 'rgba(16, 185, 129, 0.22)',
    glow: 'rgba(134, 239, 172, 0.34)',
    sparkRgb: ['16,185,129', '134,239,172', '253,230,138'],
  },
  {
    id: 'cinco_de_mayo',
    name: 'Cinco de Mayo',
    shortLabel: 'Cinco de Mayo',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Mexico / United States',
    dateRule: 'May 5',
    ruleType: 'fixed',
    history:
      "Commemorates the Mexican army's unexpected victory over the French Empire at the Battle of Puebla on May 5, 1862. Widely celebrated in the U.S. as a celebration of Mexican-American culture.",
    motif: 'tricolor_spark',
    accent: '#22c55e',
    accentSoft: 'rgba(34, 197, 94, 0.24)',
    glow: 'rgba(239, 68, 68, 0.36)',
    sparkRgb: ['34,197,94', '248,250,252', '239,68,68'],
  },
  {
    id: 'mothers_day',
    name: "Mother's Day",
    shortLabel: "Mother's Day",
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States / Global',
    dateRule: '2nd Sunday of May',
    ruleType: 'floating',
    established: '1908 / 1914',
    history:
      "Founded in 1908 by Anna Jarvis in Grafton, West Virginia, to honor her mother's peace activism; proclaimed a U.S. national observance by President Woodrow Wilson in 1914.",
    motif: 'spring_blossom',
    accent: '#f472b6',
    accentSoft: 'rgba(244, 114, 182, 0.24)',
    glow: 'rgba(253, 230, 138, 0.36)',
    sparkRgb: ['244,114,182', '251,207,232', '253,230,138'],
  },
  {
    id: 'flag_day',
    name: 'Flag Day',
    shortLabel: 'Flag Day',
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States',
    dateRule: 'June 14',
    ruleType: 'fixed',
    history:
      'Commemorates the adoption of the United States flag on June 14, 1777, by resolution of the Second Continental Congress.',
    motif: 'patriotic_star',
    accent: '#ef4444',
    accentSoft: 'rgba(96, 165, 250, 0.22)',
    glow: 'rgba(239, 68, 68, 0.34)',
    sparkRgb: ['96,165,250', '248,250,252', '239,68,68'],
  },
  {
    id: 'fathers_day',
    name: "Father's Day",
    shortLabel: "Father's Day",
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States / Global',
    dateRule: '3rd Sunday of June',
    ruleType: 'floating',
    established: '1910 / 1972',
    history:
      'Founded in 1910 in Spokane, Washington, by Sonora Smart Dodd to honor her Civil War veteran father; made a permanent U.S. national observance by Richard Nixon in 1972.',
    motif: 'crown_star',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    glow: 'rgba(251, 191, 36, 0.34)',
    sparkRgb: ['56,189,248', '251,191,36', '226,232,240'],
  },
  {
    id: 'summer_solstice',
    name: 'Summer Solstice',
    shortLabel: 'Summer Solstice',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Astronomical',
    dateRule: 'June 20-22',
    ruleType: 'astronomical',
    history:
      'The longest day of the year in the Northern Hemisphere. Historically celebrated by ancient cultures (e.g., Midsummer, Stonehenge gatherings).',
    motif: 'solstice_rays',
    accent: '#facc15',
    accentSoft: 'rgba(250, 204, 21, 0.26)',
    glow: 'rgba(251, 146, 60, 0.42)',
    sparkRgb: ['250,204,21', '251,146,60', '254,240,138'],
  },
  {
    id: 'autumnal_equinox',
    name: 'Autumnal Equinox',
    shortLabel: 'Autumn Equinox',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Astronomical',
    dateRule: 'Sep 22-24',
    ruleType: 'astronomical',
    history:
      'Marks the Sun crossing the celestial equator southward, signaling the astronomical start of autumn and harvest festivals worldwide.',
    motif: 'autumn_leaf',
    accent: '#ea580c',
    accentSoft: 'rgba(234, 88, 12, 0.24)',
    glow: 'rgba(245, 158, 11, 0.38)',
    sparkRgb: ['234,88,12', '245,158,11', '253,230,138'],
  },
  {
    id: 'halloween',
    name: 'Halloween',
    shortLabel: 'Halloween',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Cultural',
    dateRule: 'Oct 31',
    ruleType: 'fixed',
    history:
      "Evolved from the ancient Celtic festival of Samhain, marking the end of harvest and the start of winter when the boundary between the living and dead was believed to thin; later merged with Christian All Hallows' Eve.",
    motif: 'pumpkin',
    accent: '#f97316',
    accentSoft: 'rgba(167, 139, 250, 0.24)',
    glow: 'rgba(249, 115, 22, 0.40)',
    sparkRgb: ['249,115,22', '167,139,250', '251,191,36'],
  },
  {
    id: 'election_day',
    name: 'Election Day (U.S.)',
    shortLabel: 'Election Day',
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States',
    dateRule: '1st Tuesday after 1st Monday of Nov',
    ruleType: 'floating',
    established: '1845',
    history:
      'Established by Congress in 1845 to standardize federal elections; placed in November after harvest and on Tuesday to allow rural voters a day of travel after Sunday Sabbath.',
    motif: 'patriotic_star',
    accent: '#60a5fa',
    accentSoft: 'rgba(96, 165, 250, 0.24)',
    glow: 'rgba(248, 113, 113, 0.34)',
    sparkRgb: ['96,165,250', '248,250,252', '248,113,113'],
  },
  {
    id: 'black_friday',
    name: 'Black Friday',
    shortLabel: 'Black Friday',
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States / Retail',
    dateRule: 'Day after U.S. Thanksgiving',
    ruleType: 'floating',
    history:
      'Marks the unofficial start of the Christmas shopping season. The term originated in Philadelphia in the 1950s to describe heavy post-Thanksgiving traffic and crowds.',
    motif: 'crown_star',
    accent: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.22)',
    glow: 'rgba(148, 163, 184, 0.34)',
    sparkRgb: ['251,191,36', '226,232,240', '245,158,11'],
  },
  {
    id: 'winter_solstice',
    name: 'Winter Solstice',
    shortLabel: 'Winter Solstice',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Astronomical',
    dateRule: 'Dec 21-22',
    ruleType: 'astronomical',
    history:
      'The shortest day of the year in the Northern Hemisphere. Celebrated since antiquity (e.g., Yule, Saturnalia, Dongzhi) as the symbolic return of light.',
    motif: 'solstice_rays',
    accent: '#7dd3fc',
    accentSoft: 'rgba(125, 211, 252, 0.24)',
    glow: 'rgba(253, 224, 71, 0.38)',
    sparkRgb: ['125,211,252', '253,224,71', '248,250,252'],
    wintryBoost: 0.25,
  },
  {
    id: 'christmas_eve',
    name: 'Christmas Eve',
    shortLabel: 'Christmas Eve',
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global / Christian',
    dateRule: 'Dec 24',
    ruleType: 'fixed',
    history:
      'The evening before Christmas Day; the primary time for gift-giving and feasting in much of Europe and Latin America.',
    motif: 'candle_flame',
    accent: '#fcd34d',
    accentSoft: 'rgba(52, 211, 153, 0.22)',
    glow: 'rgba(251, 191, 36, 0.40)',
    sparkRgb: ['252,211,77', '52,211,153', '244,63,94'],
    wintryBoost: 0.34,
  },
  {
    id: 'kwanzaa',
    name: 'Kwanzaa',
    shortLabel: 'Kwanzaa',
    category: 'cultural_seasonal',
    traditionOrRegion: 'United States / Pan-African',
    dateRule: 'Dec 26 - Jan 1',
    ruleType: 'fixed',
    established: '1966',
    history:
      'A seven-day Pan-African cultural festival created in 1966 by Dr. Maulana Karenga in the U.S. to celebrate African heritage, community, and seven core principles (Nguzo Saba).',
    motif: 'kinara',
    accent: '#22c55e',
    accentSoft: 'rgba(239, 68, 68, 0.22)',
    glow: 'rgba(251, 191, 36, 0.38)',
    sparkRgb: ['239,68,68', '251,191,36', '34,197,94'],
  },
  {
    id: 'new_years_eve',
    name: "New Year's Eve",
    shortLabel: "New Year's Eve",
    category: 'cultural_seasonal',
    traditionOrRegion: 'Global',
    dateRule: 'Dec 31',
    ruleType: 'fixed',
    history:
      "The final day of the Gregorian calendar year, celebrated worldwide with countdowns, fireworks, and cultural traditions like Scotland's Hogmanay and Japan's Omisoka.",
    motif: 'firework_burst',
    accent: '#fde047',
    accentSoft: 'rgba(253, 224, 71, 0.26)',
    glow: 'rgba(56, 189, 248, 0.42)',
    sparkRgb: ['253,224,71', '248,250,252', '56,189,248'],
    fireworks: true,
    wintryBoost: 0.24,
  },

  // ── 3. Major World Religious & Cultural Holidays (18) ─────────────────────
  {
    id: 'lunar',
    name: 'Lunar New Year (Spring Festival)',
    shortLabel: 'Lunar New Year',
    category: 'world_religious',
    traditionOrRegion: 'East Asian / Cultural',
    dateRule: 'New Moon between Jan 21 - Feb 20 (Lunisolar)',
    ruleType: 'lunisolar',
    history:
      'Marks the beginning of the traditional lunisolar calendar year. Celebrated for over 3,500 years in China, Korea (Seollal), Vietnam (Tet), and across Asia with family reunions and symbolic renewal.',
    motif: 'lantern',
    accent: '#ef4444',
    accentSoft: 'rgba(239, 68, 68, 0.22)',
    glow: 'rgba(251, 191, 36, 0.44)',
    sparkRgb: ['239,68,68', '251,191,36', '253,230,138'],
    fireworks: true,
  },
  {
    id: 'epiphany',
    name: "Epiphany (Three Kings' Day)",
    shortLabel: 'Epiphany',
    category: 'world_religious',
    traditionOrRegion: 'Christian',
    dateRule: 'Jan 6',
    ruleType: 'fixed',
    history:
      'Commemorates the visit of the Magi (Three Wise Men) to the infant Jesus and marks the end of the Twelve Days of Christmas.',
    motif: 'crown_star',
    accent: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.24)',
    glow: 'rgba(167, 139, 250, 0.36)',
    sparkRgb: ['251,191,36', '167,139,250', '248,250,252'],
  },
  {
    id: 'orthodox_christmas',
    name: 'Orthodox Christmas',
    shortLabel: 'Orthodox Xmas',
    category: 'world_religious',
    traditionOrRegion: 'Eastern Orthodox',
    dateRule: 'Jan 7 (Gregorian)',
    ruleType: 'fixed',
    history:
      'Celebrates the birth of Jesus according to the Julian calendar, which currently falls 13 days behind the Gregorian calendar.',
    motif: 'candle_flame',
    accent: '#f59e0b',
    accentSoft: 'rgba(245, 158, 11, 0.24)',
    glow: 'rgba(253, 230, 138, 0.38)',
    sparkRgb: ['245,158,11', '253,230,138', '248,250,252'],
    wintryBoost: 0.25,
  },
  {
    id: 'maha_shivaratri',
    name: 'Maha Shivaratri',
    shortLabel: 'Shivaratri',
    category: 'world_religious',
    traditionOrRegion: 'Hindu',
    dateRule: '14th night of Phalguna (Feb/Mar)',
    ruleType: 'lunisolar',
    history:
      '"The Great Night of Shiva," honoring Lord Shiva through fasting, night-long vigils, and meditation.',
    motif: 'crescent_star',
    accent: '#818cf8',
    accentSoft: 'rgba(129, 140, 248, 0.24)',
    glow: 'rgba(56, 189, 248, 0.38)',
    sparkRgb: ['129,140,248', '56,189,248', '224,242,254'],
  },
  {
    id: 'holi',
    name: 'Holi',
    shortLabel: 'Holi',
    category: 'world_religious',
    traditionOrRegion: 'Hindu',
    dateRule: 'Full Moon of Phalguna (Feb/Mar)',
    ruleType: 'lunisolar',
    history:
      'The Festival of Colors, celebrating the arrival of spring, the triumph of good over evil (the legend of Prahlada and Holika), and divine love.',
    motif: 'holi_powder',
    accent: '#ec4899',
    accentSoft: 'rgba(236, 72, 153, 0.26)',
    glow: 'rgba(250, 204, 21, 0.40)',
    sparkRgb: ['236,72,153', '250,204,21', '34,211,238'],
  },
  {
    id: 'nowruz',
    name: 'Nowruz',
    shortLabel: 'Nowruz',
    category: 'world_religious',
    traditionOrRegion: 'Persian / Zoroastrian',
    dateRule: 'Vernal Equinox (Mar 20-21)',
    ruleType: 'astronomical',
    history:
      'The Iranian New Year, celebrated for over 3,000 years across Western and Central Asia to mark spring and renewal.',
    motif: 'sun_equinox',
    accent: '#10b981',
    accentSoft: 'rgba(16, 185, 129, 0.24)',
    glow: 'rgba(251, 191, 36, 0.40)',
    sparkRgb: ['16,185,129', '251,191,36', '244,114,182'],
  },
  {
    id: 'good_friday',
    name: 'Good Friday',
    shortLabel: 'Good Friday',
    category: 'world_religious',
    traditionOrRegion: 'Christian',
    dateRule: 'Friday before Easter',
    ruleType: 'floating',
    history:
      'Commemorates the crucifixion and death of Jesus Christ at Calvary.',
    motif: 'candle_flame',
    accent: '#a78bfa',
    accentSoft: 'rgba(167, 139, 250, 0.22)',
    glow: 'rgba(226, 232, 240, 0.30)',
    sparkRgb: ['167,139,250', '226,232,240', '251,191,36'],
  },
  {
    id: 'easter',
    name: 'Easter Sunday',
    shortLabel: 'Easter',
    category: 'world_religious',
    traditionOrRegion: 'Christian',
    dateRule: '1st Sunday after 1st Full Moon on/after Mar 21',
    ruleType: 'floating',
    history:
      'Celebrates the resurrection of Jesus Christ; the foundational holiday of Christianity. Orthodox Easter uses the Julian calendar calculation.',
    motif: 'spring_blossom',
    accent: '#f9a8d4',
    accentSoft: 'rgba(249, 168, 212, 0.24)',
    glow: 'rgba(253, 224, 71, 0.38)',
    sparkRgb: ['249,168,212', '253,224,71', '134,239,172'],
  },
  {
    id: 'passover',
    name: 'Passover (Pesach)',
    shortLabel: 'Passover',
    category: 'world_religious',
    traditionOrRegion: 'Jewish',
    dateRule: '15-22 Nisan (Mar/Apr, Hebrew)',
    ruleType: 'hebrew',
    history:
      "Eight-day festival commemorating the Israelites' liberation from slavery in ancient Egypt, as recounted in the Book of Exodus.",
    motif: 'candle_flame',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    glow: 'rgba(253, 230, 138, 0.36)',
    sparkRgb: ['56,189,248', '253,230,138', '248,250,252'],
  },
  {
    id: 'vesak',
    name: 'Vesak (Buddha Day)',
    shortLabel: 'Vesak',
    category: 'world_religious',
    traditionOrRegion: 'Buddhist',
    dateRule: 'Full Moon of Vesakha (Apr/May)',
    ruleType: 'lunisolar',
    history:
      'Commemorates the birth, enlightenment (Nirvana), and passing (Parinirvana) of Gautama Buddha.',
    motif: 'lotus_blossom',
    accent: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.24)',
    glow: 'rgba(249, 168, 212, 0.36)',
    sparkRgb: ['251,191,36', '249,168,212', '254,243,199'],
  },
  {
    id: 'ramadan',
    name: 'Ramadan',
    shortLabel: 'Ramadan',
    category: 'world_religious',
    traditionOrRegion: 'Islamic',
    dateRule: '9th month of Hijri calendar (Lunar, shifts ~11 days/yr)',
    ruleType: 'lunar',
    history:
      'The holiest month in Islam, marking the first revelation of the Quran to the Prophet Muhammad. Observed with daily fasting from dawn to sunset.',
    motif: 'crescent_star',
    accent: '#fbbf24',
    accentSoft: 'rgba(16, 185, 129, 0.22)',
    glow: 'rgba(251, 191, 36, 0.38)',
    sparkRgb: ['251,191,36', '16,185,129', '253,230,138'],
  },
  {
    id: 'eid_al_fitr',
    name: 'Eid al-Fitr',
    shortLabel: 'Eid al-Fitr',
    category: 'world_religious',
    traditionOrRegion: 'Islamic',
    dateRule: '1 Shawwal (Lunar)',
    ruleType: 'lunar',
    history:
      '"Festival of Breaking the Fast," celebrating the end of Ramadan with communal prayers, charity (Zakat al-Fitr), and feasting.',
    motif: 'crescent_star',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.24)',
    glow: 'rgba(251, 191, 36, 0.42)',
    sparkRgb: ['52,211,153', '251,191,36', '254,243,199'],
  },
  {
    id: 'eid_al_adha',
    name: 'Eid al-Adha',
    shortLabel: 'Eid al-Adha',
    category: 'world_religious',
    traditionOrRegion: 'Islamic',
    dateRule: '10 Dhu al-Hijjah (Lunar)',
    ruleType: 'lunar',
    history:
      '"Festival of Sacrifice," honoring Prophet Ibrahim\'s willingness to sacrifice his son in obedience to God; coincides with the conclusion of the Hajj pilgrimage.',
    motif: 'crescent_star',
    accent: '#10b981',
    accentSoft: 'rgba(16, 185, 129, 0.24)',
    glow: 'rgba(253, 230, 138, 0.38)',
    sparkRgb: ['16,185,129', '253,230,138', '224,242,254'],
  },
  {
    id: 'rosh_hashanah',
    name: 'Rosh Hashanah',
    shortLabel: 'Rosh Hashanah',
    category: 'world_religious',
    traditionOrRegion: 'Jewish',
    dateRule: '1-2 Tishrei (Sep/Oct, Hebrew)',
    ruleType: 'hebrew',
    history:
      'The Jewish New Year, marking the beginning of the High Holy Days and a ten-day period of reflection and repentance.',
    motif: 'crown_star',
    accent: '#fbbf24',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    glow: 'rgba(251, 191, 36, 0.38)',
    sparkRgb: ['251,191,36', '56,189,248', '248,250,252'],
  },
  {
    id: 'yom_kippur',
    name: 'Yom Kippur',
    shortLabel: 'Yom Kippur',
    category: 'world_religious',
    traditionOrRegion: 'Jewish',
    dateRule: '10 Tishrei (Sep/Oct, Hebrew)',
    ruleType: 'hebrew',
    history:
      'The Day of Atonement; the holiest day in Judaism, observed with a 25-hour fast and intensive prayer.',
    motif: 'candle_flame',
    accent: '#e0f2fe',
    accentSoft: 'rgba(224, 242, 254, 0.22)',
    glow: 'rgba(253, 230, 138, 0.34)',
    sparkRgb: ['224,242,254', '253,230,138', '248,250,252'],
  },
  {
    id: 'diwali',
    name: 'Diwali (Deepavali)',
    shortLabel: 'Diwali',
    category: 'world_religious',
    traditionOrRegion: 'Hindu / Sikh / Jain',
    dateRule: 'New Moon of Kartika (Oct/Nov)',
    ruleType: 'lunisolar',
    history:
      'The five-day Festival of Lights, symbolizing the victory of light over darkness and knowledge over ignorance (associated with Lord Rama\'s return to Ayodhya and Goddess Lakshmi).',
    motif: 'diya_lamp',
    accent: '#f59e0b',
    accentSoft: 'rgba(245, 158, 11, 0.28)',
    glow: 'rgba(251, 191, 36, 0.46)',
    sparkRgb: ['245,158,11', '251,191,36', '249,115,22'],
    fireworks: true,
  },
  {
    id: 'dia_de_los_muertos',
    name: 'Dia de los Muertos',
    shortLabel: 'Dia Muertos',
    category: 'world_religious',
    traditionOrRegion: 'Mexican / Cultural',
    dateRule: 'Nov 1-2',
    ruleType: 'fixed',
    history:
      "Blends indigenous Mesoamerican rituals honoring ancestors with Catholic All Saints' and All Souls' Days; families build ofrendas (altars) to welcome departed loved ones.",
    motif: 'marigold_petal',
    accent: '#f97316',
    accentSoft: 'rgba(249, 115, 22, 0.24)',
    glow: 'rgba(168, 85, 247, 0.38)',
    sparkRgb: ['249,115,22', '168,85,247', '250,204,21'],
  },
  {
    id: 'hanukkah',
    name: 'Hanukkah (Chanukah)',
    shortLabel: 'Hanukkah',
    category: 'world_religious',
    traditionOrRegion: 'Jewish',
    dateRule: '25 Kislev - 2 Tevet (Nov/Dec, Hebrew)',
    ruleType: 'hebrew',
    history:
      'Eight-day Festival of Lights commemorating the 2nd-century BCE Maccabean Revolt and the rededication of the Second Temple in Jerusalem.',
    motif: 'menorah',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.24)',
    glow: 'rgba(251, 191, 36, 0.40)',
    sparkRgb: ['56,189,248', '224,242,254', '251,191,36'],
    wintryBoost: 0.32,
  },

  // ── 4. Major International & National Holidays (10) ───────────────────────
  {
    id: 'australia_day',
    name: 'Australia Day',
    shortLabel: 'Australia Day',
    category: 'international',
    traditionOrRegion: 'Australia',
    dateRule: 'Jan 26',
    ruleType: 'fixed',
    history:
      'Marks the 1788 arrival of the First Fleet at Port Jackson, New South Wales.',
    motif: 'patriotic_star',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    glow: 'rgba(251, 191, 36, 0.34)',
    sparkRgb: ['56,189,248', '251,191,36', '248,250,252'],
  },
  {
    id: 'intl_womens_day',
    name: "International Women's Day",
    shortLabel: "Women's Day",
    category: 'international',
    traditionOrRegion: 'Global (UN)',
    dateRule: 'Mar 8',
    ruleType: 'fixed',
    established: '1975 (UN)',
    history:
      "Grew out of early 20th-century labor and women's suffrage movements in North America and Europe; formally adopted by the UN in 1975.",
    motif: 'spring_blossom',
    accent: '#a855f7',
    accentSoft: 'rgba(168, 85, 247, 0.24)',
    glow: 'rgba(244, 114, 182, 0.38)',
    sparkRgb: ['168,85,247', '244,114,182', '248,250,252'],
  },
  {
    id: 'anzac_day',
    name: 'Anzac Day',
    shortLabel: 'Anzac Day',
    category: 'international',
    traditionOrRegion: 'Australia & New Zealand',
    dateRule: 'Apr 25',
    ruleType: 'fixed',
    history:
      'Commemorates the 1915 landing of the Australian and New Zealand Army Corps at Gallipoli during WWI; honors all who served in wars.',
    motif: 'poppy_wreath',
    accent: '#ef4444',
    accentSoft: 'rgba(239, 68, 68, 0.22)',
    glow: 'rgba(253, 230, 138, 0.32)',
    sparkRgb: ['239,68,68', '253,230,138', '148,163,184'],
  },
  {
    id: 'may_day',
    name: "International Workers' Day (May Day)",
    shortLabel: 'May Day',
    category: 'international',
    traditionOrRegion: 'Global (80+ countries)',
    dateRule: 'May 1',
    ruleType: 'fixed',
    history:
      'Commemorates the 1886 Haymarket affair in Chicago and the global struggle for the 8-hour workday; also overlaps with ancient European spring festivals.',
    motif: 'spring_blossom',
    accent: '#f43f5e',
    accentSoft: 'rgba(244, 63, 94, 0.22)',
    glow: 'rgba(253, 224, 71, 0.34)',
    sparkRgb: ['244,63,94', '134,239,172', '253,224,71'],
  },
  {
    id: 'canada_day',
    name: 'Canada Day',
    shortLabel: 'Canada Day',
    category: 'international',
    traditionOrRegion: 'Canada',
    dateRule: 'July 1',
    ruleType: 'fixed',
    established: '1867',
    history:
      'Celebrates the 1867 enactment of the Constitution Act, which united three British colonies into the Dominion of Canada.',
    motif: 'maple_leaf',
    accent: '#ef4444',
    accentSoft: 'rgba(239, 68, 68, 0.24)',
    glow: 'rgba(248, 250, 252, 0.38)',
    sparkRgb: ['239,68,68', '248,250,252', '252,165,165'],
    fireworks: true,
  },
  {
    id: 'bastille_day',
    name: 'Bastille Day',
    shortLabel: 'Bastille Day',
    category: 'international',
    traditionOrRegion: 'France',
    dateRule: 'July 14',
    ruleType: 'fixed',
    history:
      'Commemorates the Storming of the Bastille prison on July 14, 1789, a turning point of the French Revolution.',
    motif: 'tricolor_spark',
    accent: '#3b82f6',
    accentSoft: 'rgba(59, 130, 246, 0.24)',
    glow: 'rgba(239, 68, 68, 0.38)',
    sparkRgb: ['59,130,246', '248,250,252', '239,68,68'],
    fireworks: true,
  },
  {
    id: 'guy_fawkes_night',
    name: 'Guy Fawkes Night (Bonfire Night)',
    shortLabel: 'Bonfire Night',
    category: 'international',
    traditionOrRegion: 'United Kingdom',
    dateRule: 'Nov 5',
    ruleType: 'fixed',
    history:
      'Marks the failure of the 1605 Gunpowder Plot, in which Catholic conspirators attempted to blow up the House of Lords and King James I.',
    motif: 'bonfire_ember',
    accent: '#f97316',
    accentSoft: 'rgba(249, 115, 22, 0.26)',
    glow: 'rgba(251, 191, 36, 0.42)',
    sparkRgb: ['249,115,22', '251,191,36', '239,68,68'],
    fireworks: true,
  },
  {
    id: 'remembrance_day',
    name: 'Remembrance Day',
    shortLabel: 'Remembrance',
    category: 'international',
    traditionOrRegion: 'Commonwealth',
    dateRule: 'Nov 11',
    ruleType: 'fixed',
    history:
      'Honors armed forces members who died in the line of duty since WWI; shares its Armistice Day origin with U.S. Veterans Day.',
    motif: 'poppy_wreath',
    accent: '#dc2626',
    accentSoft: 'rgba(220, 38, 38, 0.22)',
    glow: 'rgba(248, 250, 252, 0.32)',
    sparkRgb: ['220,38,38', '248,250,252', '148,163,184'],
  },
  {
    id: 'human_rights_day',
    name: 'Human Rights Day',
    shortLabel: 'Human Rights',
    category: 'international',
    traditionOrRegion: 'Global (UN)',
    dateRule: 'Dec 10',
    ruleType: 'fixed',
    established: '1948',
    history:
      'Marks the 1948 adoption of the Universal Declaration of Human Rights by the United Nations General Assembly.',
    motif: 'olive_dove',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    glow: 'rgba(248, 250, 252, 0.34)',
    sparkRgb: ['56,189,248', '248,250,252', '253,230,138'],
  },
  {
    id: 'boxing_day',
    name: 'Boxing Day',
    shortLabel: 'Boxing Day',
    category: 'international',
    traditionOrRegion: 'UK / Commonwealth',
    dateRule: 'Dec 26',
    ruleType: 'fixed',
    history:
      'Originated in the UK as a day when employers and the wealthy gave "Christmas boxes" of money, food, or gifts to servants and the poor.',
    motif: 'tree_star',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.22)',
    glow: 'rgba(225, 29, 72, 0.34)',
    sparkRgb: ['52,211,153', '225,29,72', '253,230,138'],
  },
];

export const HOLIDAY_MAP: Record<SpecialEventId, HolidayDefinition> = Object.fromEntries(
  HOLIDAY_DATASET.map((h) => [h.id, h]),
) as Record<SpecialEventId, HolidayDefinition>;

// ── Date Calculation Helpers ────────────────────────────────────────────────

export function utcDayNumber(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function dateFromUtcDayNumber(dayNum: number): CalendarDate {
  const dt = new Date(dayNum * 86_400_000);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

export function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  return dateFromUtcDayNumber(utcDayNumber(date.year, date.month, date.day) + days);
}

export function nthWeekdayOfMonth(
  year: number,
  month: number,
  weekday: number,
  nth: number,
): CalendarDate {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const firstOffset = (weekday - firstDow + 7) % 7;
  const day = 1 + firstOffset + (nth - 1) * 7;
  return { year, month, day };
}

export function lastWeekdayOfMonth(
  year: number,
  month: number,
  weekday: number,
): CalendarDate {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastDow = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay();
  const backOffset = (lastDow - weekday + 7) % 7;
  return { year, month, day: lastDay - backOffset };
}

/**
 * Anonymous Gregorian Computus (Meeus/Jones/Butcher) for Western Easter Sunday.
 */
export function computeGregorianEaster(year: number): CalendarDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { year, month, day };
}

export function computeGoodFriday(year: number): CalendarDate {
  return addCalendarDays(computeGregorianEaster(year), -2);
}

/**
 * U.S. Presidential Inauguration Day (20th Amendment, 1937+):
 * Jan 20 every 4th year after 1937 (1937, 1941, ..., 2025, 2029), moving to Jan 21 if Jan 20 is Sunday.
 */
export function computeInaugurationDate(year: number): CalendarDate | null {
  if (year < 1937 || (year - 1937) % 4 !== 0) return null;
  const dow = new Date(Date.UTC(year, 0, 20)).getUTCDay();
  return { year, month: 1, day: dow === 0 ? 21 : 20 };
}

/**
 * Jean Meeus Astronomical Algorithms mean UTC equinox/solstice JDE polynomials
 * converted cleanly into UTC calendar dates.
 */
function julianDayToUtcDate(jde: number): CalendarDate {
  const z = Math.floor(jde + 0.5);
  const alpha = Math.floor((z - 1867216.25) / 36524.25);
  const a = z + 1 + alpha - Math.floor(alpha / 4);
  const b = a + 1524;
  const c = Math.floor((b - 122.1) / 365.25);
  const d = Math.floor(365.25 * c);
  const e = Math.floor((b - d) / 30.6001);
  const day = b - d - Math.floor(30.6001 * e);
  const month = e < 14 ? e - 1 : e - 13;
  const year = month > 2 ? c - 4716 : c - 4715;
  return { year, month, day };
}

export function computeAstronomicalSeasonDates(year: number): {
  vernalEquinox: CalendarDate;
  summerSolstice: CalendarDate;
  autumnalEquinox: CalendarDate;
  winterSolstice: CalendarDate;
} {
  const y = (year - 2000) / 1000;
  const y2 = y * y;
  const y3 = y2 * y;
  const y4 = y3 * y;

  const jdeMarch = 2451623.80984 + 365242.37404 * y + 0.05169 * y2 - 0.00411 * y3 - 0.00057 * y4;
  const jdeJune = 2451716.56767 + 365241.62603 * y + 0.00325 * y2 + 0.00888 * y3 - 0.0003 * y4;
  const jdeSep = 2451810.21715 + 365242.01767 * y - 0.11575 * y2 + 0.00337 * y3 + 0.00078 * y4;
  const jdeDec = 2451900.05952 + 365242.74049 * y - 0.06223 * y2 - 0.00823 * y3 + 0.00032 * y4;

  return {
    vernalEquinox: julianDayToUtcDate(jdeMarch),
    summerSolstice: julianDayToUtcDate(jdeJune),
    autumnalEquinox: julianDayToUtcDate(jdeSep),
    winterSolstice: julianDayToUtcDate(jdeDec),
  };
}

// ── Verified Multi-Year Tables (2024-2035) + Intl Runtime Fallbacks ────────

export const HANUKKAH_FIRST_EVE: Record<number, [number, number]> = {
  2024: [12, 25],
  2025: [12, 14],
  2026: [12, 4],
  2027: [12, 24],
  2028: [12, 12],
  2029: [12, 1],
  2030: [12, 20],
  2031: [12, 9],
  2032: [11, 27],
  2033: [12, 16],
  2034: [12, 6],
  2035: [12, 25],
};

export const LUNAR_NEW_YEAR: Record<number, [number, number]> = {
  2024: [2, 10],
  2025: [1, 29],
  2026: [2, 17],
  2027: [2, 6],
  2028: [1, 26],
  2029: [2, 13],
  2030: [2, 3],
  2031: [1, 23],
  2032: [2, 11],
  2033: [1, 31],
  2034: [2, 19],
  2035: [2, 8],
};

// First full day (15 Nisan)
const PASSOVER_START: Record<number, [number, number]> = {
  2024: [4, 23],
  2025: [4, 13],
  2026: [4, 2],
  2027: [4, 22],
  2028: [4, 11],
  2029: [3, 31],
  2030: [4, 18],
  2031: [4, 8],
  2032: [3, 27],
  2033: [4, 14],
  2034: [4, 4],
  2035: [4, 24],
};

const ROSH_HASHANAH_START: Record<number, [number, number]> = {
  2024: [10, 3],
  2025: [9, 23],
  2026: [9, 12],
  2027: [10, 2],
  2028: [9, 21],
  2029: [9, 10],
  2030: [9, 28],
  2031: [9, 18],
  2032: [9, 6],
  2033: [9, 24],
  2034: [9, 14],
  2035: [10, 4],
};

const RAMADAN_START: Record<number, [number, number]> = {
  2024: [3, 11],
  2025: [3, 1],
  2026: [2, 18],
  2027: [2, 8],
  2028: [1, 28],
  2029: [1, 16],
  2030: [1, 5],
  2031: [12, 15],
  2032: [12, 4],
  2033: [11, 23],
  2034: [11, 12],
  2035: [11, 2],
};

const EID_AL_FITR_DATE: Record<number, [number, number]> = {
  2024: [4, 10],
  2025: [3, 30],
  2026: [3, 20],
  2027: [3, 9],
  2028: [2, 26],
  2029: [2, 14],
  2030: [2, 4],
  2031: [1, 24],
  2032: [1, 14],
  2033: [1, 2],
  2034: [12, 12],
  2035: [12, 1],
};

const EID_AL_ADHA_DATE: Record<number, [number, number]> = {
  2024: [6, 16],
  2025: [6, 6],
  2026: [5, 27],
  2027: [5, 16],
  2028: [5, 5],
  2029: [4, 24],
  2030: [4, 13],
  2031: [4, 2],
  2032: [3, 22],
  2033: [3, 12],
  2034: [3, 1],
  2035: [2, 18],
};

const MAHA_SHIVARATRI_DATE: Record<number, [number, number]> = {
  2024: [3, 8],
  2025: [2, 26],
  2026: [2, 15],
  2027: [3, 6],
  2028: [2, 23],
  2029: [2, 11],
  2030: [3, 2],
  2031: [2, 20],
  2032: [3, 10],
  2033: [2, 27],
  2034: [2, 16],
  2035: [3, 7],
};

const HOLI_DATE: Record<number, [number, number]> = {
  2024: [3, 25],
  2025: [3, 14],
  2026: [3, 4],
  2027: [3, 22],
  2028: [3, 11],
  2029: [3, 1],
  2030: [3, 20],
  2031: [3, 9],
  2032: [3, 27],
  2033: [3, 16],
  2034: [3, 5],
  2035: [3, 24],
};

const VESAK_DATE: Record<number, [number, number]> = {
  2024: [5, 23],
  2025: [5, 12],
  2026: [5, 1],
  2027: [5, 20],
  2028: [5, 9],
  2029: [5, 27],
  2030: [5, 17],
  2031: [5, 6],
  2032: [5, 24],
  2033: [5, 14],
  2034: [5, 3],
  2035: [5, 22],
};

const DIWALI_DATE: Record<number, [number, number]> = {
  2024: [11, 1],
  2025: [10, 20],
  2026: [11, 8],
  2027: [10, 29],
  2028: [10, 17],
  2029: [11, 5],
  2030: [10, 26],
  2031: [11, 14],
  2032: [11, 2],
  2033: [10, 22],
  2034: [11, 10],
  2035: [10, 30],
};

function scanIntlCalendarDate(
  year: number,
  locale: string,
  targetMonthMatcher: (monthName: string) => boolean,
  targetDay: number,
  searchMonthHint: number,
): CalendarDate | null {
  try {
    const fmt = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      month: 'long',
      day: 'numeric',
    });
    const center = utcDayNumber(year, searchMonthHint, 15);
    for (let offset = -40; offset <= 45; offset++) {
      const candidate = dateFromUtcDayNumber(center + offset);
      if (candidate.year !== year) continue;
      const parts = fmt.formatToParts(new Date(Date.UTC(candidate.year, candidate.month - 1, candidate.day, 12)));
      const monthVal = parts.find((p) => p.type === 'month')?.value ?? '';
      const dayVal = Number(parts.find((p) => p.type === 'day')?.value ?? '0');
      if (targetMonthMatcher(monthVal.toLowerCase()) && dayVal === targetDay) {
        return candidate;
      }
    }
  } catch {
    /* fallback below */
  }
  return null;
}

export function resolveHolidayDatesForYear(
  id: SpecialEventId,
  year: number,
): HolidayOccurrence | null {
  const holiday = HOLIDAY_MAP[id];
  if (!holiday) return null;

  const single = (month: number, day: number): HolidayOccurrence => ({
    holiday,
    start: { year, month, day },
    end: { year, month, day },
  });
  const fromDate = (start: CalendarDate, lengthDays = 1): HolidayOccurrence => ({
    holiday,
    start,
    end: lengthDays > 1 ? addCalendarDays(start, lengthDays - 1) : start,
  });

  switch (id) {
    // U.S. Federal
    case 'newyear':
      return single(1, 1);
    case 'mlk_day':
      return fromDate(nthWeekdayOfMonth(year, 1, 1, 3));
    case 'inauguration_day': {
      const d = computeInaugurationDate(year);
      return d ? fromDate(d) : null;
    }
    case 'presidents_day':
      return fromDate(nthWeekdayOfMonth(year, 2, 1, 3));
    case 'memorial_day':
      return fromDate(lastWeekdayOfMonth(year, 5, 1));
    case 'juneteenth':
      return single(6, 19);
    case 'july4':
      return single(7, 4);
    case 'labor_day':
      return fromDate(nthWeekdayOfMonth(year, 9, 1, 1));
    case 'columbus_indigenous_day':
      return fromDate(nthWeekdayOfMonth(year, 10, 1, 2));
    case 'veterans_day':
      return single(11, 11);
    case 'thanksgiving':
      return fromDate(nthWeekdayOfMonth(year, 11, 4, 4));
    case 'christmas':
      return single(12, 25);

    // Cultural, Seasonal & Secular
    case 'groundhog_day':
      return single(2, 2);
    case 'valentine':
      return single(2, 14);
    case 'stpatricks':
      return single(3, 17);
    case 'vernal_equinox':
      return fromDate(computeAstronomicalSeasonDates(year).vernalEquinox);
    case 'april_fools':
      return single(4, 1);
    case 'earth_day':
      return single(4, 22);
    case 'arbor_day':
      return fromDate(lastWeekdayOfMonth(year, 4, 5));
    case 'cinco_de_mayo':
      return single(5, 5);
    case 'mothers_day':
      return fromDate(nthWeekdayOfMonth(year, 5, 0, 2));
    case 'flag_day':
      return single(6, 14);
    case 'fathers_day':
      return fromDate(nthWeekdayOfMonth(year, 6, 0, 3));
    case 'summer_solstice':
      return fromDate(computeAstronomicalSeasonDates(year).summerSolstice);
    case 'autumnal_equinox':
      return fromDate(computeAstronomicalSeasonDates(year).autumnalEquinox);
    case 'halloween':
      return single(10, 31);
    case 'election_day': {
      const firstMon = nthWeekdayOfMonth(year, 11, 1, 1);
      return fromDate(addCalendarDays(firstMon, 1));
    }
    case 'black_friday': {
      const th = nthWeekdayOfMonth(year, 11, 4, 4);
      return fromDate(addCalendarDays(th, 1));
    }
    case 'winter_solstice':
      return fromDate(computeAstronomicalSeasonDates(year).winterSolstice);
    case 'christmas_eve':
      return single(12, 24);
    case 'kwanzaa':
      return {
        holiday,
        start: { year, month: 12, day: 26 },
        end: { year: year + 1, month: 1, day: 1 },
      };
    case 'new_years_eve':
      return single(12, 31);

    // World Religious & Cultural
    case 'lunar': {
      const pair = LUNAR_NEW_YEAR[year];
      if (pair) return single(pair[0], pair[1]);
      return { holiday, start: { year, month: 2, day: 1 }, end: { year, month: 2, day: 1 } };
    }
    case 'epiphany':
      return single(1, 6);
    case 'orthodox_christmas':
      return single(1, 7);
    case 'maha_shivaratri': {
      const pair = MAHA_SHIVARATRI_DATE[year];
      return pair ? single(pair[0], pair[1]) : single(2, 25);
    }
    case 'holi': {
      const pair = HOLI_DATE[year];
      return pair ? single(pair[0], pair[1]) : single(3, 14);
    }
    case 'nowruz':
      return fromDate(computeAstronomicalSeasonDates(year).vernalEquinox);
    case 'good_friday':
      return fromDate(computeGoodFriday(year));
    case 'easter':
      return fromDate(computeGregorianEaster(year));
    case 'passover': {
      const pair = PASSOVER_START[year];
      if (pair) return fromDate({ year, month: pair[0], day: pair[1] }, 8);
      const scanned = scanIntlCalendarDate(year, 'en-US-u-ca-hebrew', (m) => m.includes('nisan'), 15, 4);
      return scanned ? fromDate(scanned, 8) : null;
    }
    case 'vesak': {
      const pair = VESAK_DATE[year];
      return pair ? single(pair[0], pair[1]) : single(5, 15);
    }
    case 'ramadan': {
      const pair = RAMADAN_START[year];
      if (pair) return fromDate({ year, month: pair[0], day: pair[1] }, 29);
      const scanned = scanIntlCalendarDate(year, 'en-US-u-ca-islamic-umalqura', (m) => m.includes('ramadan'), 1, 3);
      return scanned ? fromDate(scanned, 29) : null;
    }
    case 'eid_al_fitr': {
      const pair = EID_AL_FITR_DATE[year];
      if (pair) return single(pair[0], pair[1]);
      const scanned = scanIntlCalendarDate(year, 'en-US-u-ca-islamic-umalqura', (m) => m.includes('shawwal'), 1, 4);
      return scanned ? fromDate(scanned) : null;
    }
    case 'eid_al_adha': {
      const pair = EID_AL_ADHA_DATE[year];
      if (pair) return single(pair[0], pair[1]);
      const scanned = scanIntlCalendarDate(year, 'en-US-u-ca-islamic-umalqura', (m) => m.includes('hijjah'), 10, 6);
      return scanned ? fromDate(scanned) : null;
    }
    case 'rosh_hashanah': {
      const pair = ROSH_HASHANAH_START[year];
      if (pair) return fromDate({ year, month: pair[0], day: pair[1] }, 2);
      const scanned = scanIntlCalendarDate(year, 'en-US-u-ca-hebrew', (m) => m.includes('tish'), 1, 9);
      return scanned ? fromDate(scanned, 2) : null;
    }
    case 'yom_kippur': {
      const rh = ROSH_HASHANAH_START[year];
      if (rh) return fromDate(addCalendarDays({ year, month: rh[0], day: rh[1] }, 9));
      const scanned = scanIntlCalendarDate(year, 'en-US-u-ca-hebrew', (m) => m.includes('tish'), 10, 10);
      return scanned ? fromDate(scanned) : null;
    }
    case 'diwali': {
      const pair = DIWALI_DATE[year];
      return pair ? fromDate({ year, month: pair[0], day: pair[1] }, 5) : single(11, 1);
    }
    case 'dia_de_los_muertos':
      return { holiday, start: { year, month: 11, day: 1 }, end: { year, month: 11, day: 2 } };
    case 'hanukkah': {
      const pair = HANUKKAH_FIRST_EVE[year];
      if (pair) return fromDate({ year, month: pair[0], day: pair[1] }, 9);
      const scanned = scanIntlCalendarDate(year, 'en-US-u-ca-hebrew', (m) => m.includes('kislev'), 25, 12);
      return scanned ? fromDate(addCalendarDays(scanned, -1), 9) : null;
    }

    // International & National
    case 'australia_day':
      return single(1, 26);
    case 'intl_womens_day':
      return single(3, 8);
    case 'anzac_day':
      return single(4, 25);
    case 'may_day':
      return single(5, 1);
    case 'canada_day':
      return single(7, 1);
    case 'bastille_day':
      return single(7, 14);
    case 'guy_fawkes_night':
      return single(11, 5);
    case 'remembrance_day':
      return single(11, 11);
    case 'human_rights_day':
      return single(12, 10);
    case 'boxing_day':
      return single(12, 26);
  }
}

export function getHolidaysForYear(
  year: number,
  categories?: readonly HolidayCategory[],
): HolidayOccurrence[] {
  const out: HolidayOccurrence[] = [];
  for (const h of HOLIDAY_DATASET) {
    if (categories && categories.length > 0 && !categories.includes(h.category)) {
      continue;
    }
    const resolved = resolveHolidayDatesForYear(h.id, year);
    if (resolved) out.push(resolved);
  }
  return out;
}
