import type { Request, Response, NextFunction } from "express";

// One request at a time per key (a league, a ladder, a session). The server runs as a
// single process, so this is enough to stop two sign-ups taking the last spot or a
// double click creating a schedule twice. The lock is released when the response ends.
const tails = new Map<string, Promise<void>>();

export function oneAtATime(keyOf: (req: Request) => string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = keyOf(req);
    const before = tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => { release = r; });
    const tail = before.then(() => mine);
    tails.set(key, tail);
    const done = () => { clearTimeout(timer); release(); if (tails.get(key) === tail) tails.delete(key); };
    const timer = setTimeout(done, 20_000);
    res.once("close", done);
    before.then(() => next());
  };
}
