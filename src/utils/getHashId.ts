import { isValidElement } from 'react';
import hashSum from 'hash-sum';

const replacer = (_key: string, value: any) => {
  // JSON does not support functions and errors
  if (typeof value === 'function' || value instanceof Error) {
    // some components have the same code and only their names are different
    return [String(value), value.displayName];
  }
  if (isValidElement(value)) {
    // other fields of the element are linked with the whole app
    const { type, key, props } = value;
    return { type, key, props };
  }
  return value;
};

/** Returns the same ID for the same parameters */
export const getHashId = (params: object) => {
  try {
    const comparableParams = JSON.parse(JSON.stringify(params, replacer));
    return hashSum(comparableParams);
  } catch {
    // the parameters cannot be compared, e.g. there is a ref of a mounted view
    return Math.random();
  }
};
