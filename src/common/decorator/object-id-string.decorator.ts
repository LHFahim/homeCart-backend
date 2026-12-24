import { Transform } from 'class-transformer';

/**
 * Serializes an ObjectId field as a string. It reads the source object because
 * class-transformer has already replaced `value` with a new, random ObjectId.
 */
export const ObjectIdString = () =>
  Transform(({ obj, key }) => obj[key]?.toString());
