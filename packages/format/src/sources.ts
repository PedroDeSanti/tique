// Live-data source IDs (§9). Firmware-owned: a face cannot define new ones.
// A numeric enum, so DataSource[29] === 'Steps'.
export enum DataSource {
  Zero = 0,
  Hour = 1,
  HourTens = 2,
  HourUnits = 3,
  AmPm = 5,
  Minute = 9,
  MinuteTens = 10,
  MinuteUnits = 11,
  Second = 13,
  SecondTens = 14,
  SecondUnits = 15,
  /** 0 = Monday … 6 = Sunday */
  Weekday = 17,
  Day = 18,
  DayTens = 19,
  DayUnits = 20,
  /** Sprite frame is zero-based (month − 1). */
  Month = 21,
  MonthTens = 22,
  MonthUnits = 23,
  Year = 24,
  YearThousands = 25,
  YearHundreds = 26,
  YearTens = 27,
  YearUnits = 28,
  Steps = 29,
  Battery = 37,
  HeartRate = 41,
  Calories = 48,
  Distance = 55,
  WeatherTemperature = 62,
  WeatherIcon = 69,
  /** 4th daily-activity goal metric; name unknown. */
  ActivityGoal4 = 70,
  ActiveTime = 71,
  Floors = 72,
  /** Type-9 complication group only. */
  ComplicationGroup = 75,
  SpO2 = 102,
  Sleep = 104,
  Zone2HourTens = 106,
  Zone2HourUnits = 107,
  Zone2MinuteTens = 109,
  Zone2MinuteUnits = 110,
  WaterIntake = 115,
  /** Pair special: picks its own font, may add a clickable overlay. */
  Zone2Name = 116,
  LocalHourPlus2 = 117,
  LocalHourPlus4 = 118,
  LocalHourPlus6 = 119,
  WeatherDescription = 120,
  Zone2Month = 122,
  Zone2Weekday = 123,
  Zone2Day = 124,
  Zone2AmPm = 125,
}

/** The four digits of a digital time, in reading order: hour tens and units, minute tens and units. */
export const TIME_DIGIT_SOURCES = [
  DataSource.HourTens,
  DataSource.HourUnits,
  DataSource.MinuteTens,
  DataSource.MinuteUnits,
] as const;

/** A picture's place on the panel: its top-left corner and size. */
export interface PanelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const rowsOverlap = (a: PanelBox, b: PanelBox) => a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Whether a still picture at `box` is the separator of a time whose hour units and minute tens are
 * at `hourUnits` and `minuteTens`: on their row and between them, like the colon of "10:08".
 */
export const isTimeSeparator = (box: PanelBox, hourUnits: PanelBox, minuteTens: PanelBox) =>
  box.x > hourUnits.x &&
  box.x + box.width < minuteTens.x + minuteTens.width &&
  rowsOverlap(box, hourUnits) &&
  rowsOverlap(box, minuteTens);

/** "Steps", or undefined for an id without a name. */
export const sourceName = (id: number): string | undefined => DataSource[id];

/** "Steps", or "source 70"-style text for an id without a name. */
export const dataSourceName = (id: number): string => sourceName(id) ?? `source ${id}`;

/** 29 for "Steps", or undefined for a name no source has. */
export function dataSourceId(name: string): number | undefined {
  const id: unknown = Reflect.get(DataSource, name);
  return typeof id === 'number' ? id : undefined;
}
