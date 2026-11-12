import { resolve } from "node:path";
export const config = {
  dir: resolve(
    process.env.CONNECT_STORAGE ||
      (process.argv.includes("--production")
        ? ".data/production"
        : ".data/development"),
  ),
  port: Number(process.env.PORT || 3029),
  host: process.env.HOST || "127.0.0.1",
};
export const limits = {
  body: 2900000,
  image: 2 * 1024 * 1024,
  pixels: 16000000,
  text: 4000,
  rooms: 100,
  page: 40,
};
