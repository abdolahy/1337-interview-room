import { DAY_MINUTES, subtractRanges } from '../shared/rules.js';

/** The room is always open, so whatever is not booked on a bookable day is free. */
export const freeRanges = bookings => subtractRanges({ start: 0, end: DAY_MINUTES }, bookings);
