import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

export const ask = async (question: string): Promise<string> => {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
};

const keys = { enter: ["\r", "\n", "\u0004"], interrupt: "\u0003", erase: ["\u007f", "\b"] };

/** Reads a line without echoing it. */
export const askHidden = (question: string): Promise<string> =>
  new Promise((resolve, reject) => {
    stdout.write(question);
    let typed = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (keys.enter.includes(char)) {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          resolve(typed);
          return;
        }
        if (char === keys.interrupt) {
          stdin.setRawMode(false);
          reject(new Error("cancelled"));
          return;
        }
        typed = keys.erase.includes(char) ? typed.slice(0, -1) : typed + char;
      }
    };
    stdin.on("data", onData);
  });
