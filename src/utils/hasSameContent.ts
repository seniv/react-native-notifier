import hashSum from 'hash-sum';
import type { Notification } from '../types';

const getContentHash = ({
  title,
  description,
  Component,
  componentProps,
}: Notification) => hashSum({ title, description, Component, componentProps });

/** Returns true if notifications look the same. Functions are compared only by their code. */
export const hasSameContent = (a: Notification, b: Notification) =>
  getContentHash(a) === getContentHash(b);
