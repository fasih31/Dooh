import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Puts a sheet at the end of the page, so the spacing or movement of the part that opens it never shifts it. */
export const Over = ({ children }: { children: ReactNode }) => createPortal(children, document.body);
