/**
 * The real league-seasons a league can play in, or be (D-201): the majors and
 * the Negro Leagues, with the years each played. The data build has the
 * scoring of every one (`environments.json` in the app); this list is what a
 * settings page needs to know without it. A test holds it to the build.
 */
export interface BigLeague { lg: string; name: string; from: number; to: number }

/** In the order a year's leagues are offered. */
export const BIG_LEAGUES: BigLeague[] = [
  { lg: "AL", name: "American League", from: 1901, to: 2025 },
  { lg: "NL", name: "National League", from: 1876, to: 2025 },
  { lg: "NNL", name: "Negro National League", from: 1920, to: 1931 },
  { lg: "ECL", name: "Eastern Colored League", from: 1923, to: 1928 },
  { lg: "ANL", name: "American Negro League", from: 1929, to: 1929 },
  { lg: "EWL", name: "East-West League", from: 1932, to: 1932 },
  { lg: "NSL", name: "Negro Southern League", from: 1932, to: 1932 },
  { lg: "NN2", name: "Negro National League II", from: 1933, to: 1948 },
  { lg: "NAL", name: "Negro American League", from: 1937, to: 1948 },
  { lg: "FL", name: "Federal League", from: 1914, to: 1915 },
  { lg: "PL", name: "Players' League", from: 1890, to: 1890 },
  { lg: "UA", name: "Union Association", from: 1884, to: 1884 },
  { lg: "AA", name: "American Association", from: 1882, to: 1891 },
  { lg: "NA", name: "National Association", from: 1871, to: 1875 },
];

/** A league's name. The independent Black clubs have players in the record book but never played a league schedule, so no league here can be theirs. */
export const leagueName = (lg: string): string => BIG_LEAGUES.find((l) => l.lg === lg)?.name ?? (lg === "IND" ? "Independent clubs" : lg);

/** The big leagues that played that year, the majors first. */
export const leaguesIn = (year: number): BigLeague[] => BIG_LEAGUES.filter((l) => year >= l.from && year <= l.to);

/** The league itself if it played that year, else the year's first. */
export const leagueThatYear = (year: number, lg: string): string => (leaguesIn(year).find((l) => l.lg === lg) ?? leaguesIn(year)[0])?.lg ?? lg;

/** Did that league use the designated hitter? (The AL from 1973; the NL in 2020 and from 2022.) */
export const hadDh = (year: number, lg: string): boolean => (lg === "AL" && year >= 1973) || (lg === "NL" && (year === 2020 || year >= 2022));
