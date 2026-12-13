import { existsSync, readFileSync } from "node:fs";
import { scenario } from "@okocraft/paper-e2e";
import {
  CHAT_PACKETS,
  HINT,
  HINT_JA,
  PLAN_FILES,
  SETTLE,
  colourOf,
  pokeFloor,
  texts,
} from "./support.ts";

/** The translation key of the hint. */
const KEY = "creativeserverpermission.hint.play-main-server";

/** An administrator's French translation, put in the runtime language folder before the server starts. */
const FRENCH = "Jouez un jour sur le serveur principal !";

const LANGUAGES = "plugins/CreativeServerPermission/languages";

const bot = (username: string, locale: string) => ({
  username,
  locale,
  recordPackets: CHAT_PACKETS,
});

export default scenario({
  id: "BT-009",
  title: "The hint is shown in the language of the player's client",
  bots: [bot("Jun", "ja_JP"), bot("Kim", "en_US"), bot("Lee", "fr_FR"), bot("Max", "de_DE")],
  files: {
    ...PLAN_FILES,
    [`${LANGUAGES}/fr.properties`]: `${KEY}=<red>${FRENCH}</red>\n`,
  },
  setupCommands: ["lp creategroup default_creative"],
  async run(env, t) {
    const [jun, kim, lee, max] = [env.bot("Jun"), env.bot("Kim"), env.bot("Lee"), env.bot("Max")];
    const all = [jun, kim, lee, max];

    await t.step("Four players with different client languages click the floor", async () => {
      await env.act(() => all.forEach(pokeFloor), {
        until: () => all.every((b) => b.messages.length > 0),
      });
      await env.settle(SETTLE);
      t.check({
        key: "languages",
        covers: ["CB-003"],
        title:
          "Each player gets the hint in the client's language: Japanese, English, the administrator's French, and English as the fallback of German",
        observed: { jun: texts(jun), kim: texts(kim), lee: texts(lee), max: texts(max) },
        expect: {
          "Jun (ja_JP) gets the bundled Japanese text": texts(jun).join() === HINT_JA,
          "Kim (en_US) gets the English default": texts(kim).join() === HINT,
          "Lee (fr_FR) gets the administrator's French text": texts(lee).join() === FRENCH,
          "Max (de_DE, not provided) gets English": texts(max).join() === HINT,
        },
      });
      t.check({
        key: "colour",
        covers: ["CB-003"],
        title: "The Japanese and the English hint are red",
        observed: {
          jun: jun.packets.map((p) => colourOf(p.data, HINT_JA)),
          kim: kim.packets.map((p) => colourOf(p.data, HINT)),
        },
        expect: {
          "the Japanese hint is red": jun.packets.some((p) => colourOf(p.data, HINT_JA) === "red"),
          "the English hint is red": kim.packets.some((p) => colourOf(p.data, HINT) === "red"),
        },
      });
    });

    await t.step("The runtime language files are read from the plugin's folder", async () => {
      const dir = `${env.server.dir}/${LANGUAGES}`;
      const read = (name: string): string =>
        existsSync(`${dir}/${name}`) ? readFileSync(`${dir}/${name}`, "utf8") : "";
      const files = {
        en: read("en.properties"),
        ja: read("ja.properties"),
        fr: read("fr.properties"),
      };
      t.check({
        key: "files",
        covers: ["CB-003"],
        title:
          "English and Japanese files are created from the defaults; the administrator's French file is kept",
        observed: { en: files.en, ja: files.ja, fr: files.fr },
        expect: {
          "en.properties has the key with the English text":
            files.en.includes(KEY) && files.en.includes("play on the main server"),
          "ja.properties has the key with the Japanese text":
            files.ja.includes(KEY) && files.ja.includes(HINT_JA),
          "fr.properties is the administrator's text, unchanged":
            files.fr === `${KEY}=<red>${FRENCH}</red>\n`,
        },
      });
    });
  },
});
