import { YankiConnect } from "npm:yanki-connect@3.0.2";
import { parse } from "jsr:@std/csv/parse";
import { encodeBase64 } from "jsr:@std/encoding/base64";
import * as path from "jsr:@std/path";


const HOST = "http://192.168.0.162";
const WORDLIST = "./wordlist.txt";
const IMAGES = "./cropped/"

const client = new YankiConnect({
  host: HOST
});

type CardDescriptor = {
  ctx: string,
  spelling: string,
  reading: string,
  definition: string,
  image: string | undefined
}


// Get deck list
const decks = await client.deck.deckNames();
console.log("Available decks:\n" +
           decks.map((n, i) => `(${i}) ${n}`).join(', '));
const input = prompt("Which deck to upload to?");
const index = parseInt(input || '');
if (isNaN(index) || index < 0 || index >= decks.length) {
  console.error("Enter a valid number.");
  Deno.exit(1);
}

const targetDeck = decks[index];

// Read data and prepare it for Anki upload
const wordlist = await readWordlist();
const images = await imageFilenames();
const notes = linkImgsToCards(wordlist, images);

console.log(notes);

console.log(`Preparing to upload ${notes.length} notes.`)

// Create notes
for (const note of notes) {
  await attemptPush(note);
}

Deno.rename(WORDLIST, WORDLIST + '.old');


async function attemptPush(note: CardDescriptor, times: number = 3) {
  try {
    const imgPath = path.join(IMAGES, note.image as string);
    const pic = await Deno.readFile(imgPath);
    await client.note.addNote({
      note: {
        modelName: 'jpSentence',
        deckName: targetDeck,
        fields: {
          SentKanji: note.ctx,
          VocabKanji: note.spelling,
          VocabFurigana: `${note.spelling}[${note.reading}]`,
          VocabDef: note.definition
        },
        picture: [{
          data: encodeBase64(pic),
          filename: note.image as string,
          fields: ['Image']
        }],
        tags: ['ankipush']
      }
    })
    console.log(`${note.spelling}: created successfully`);
    note.image ? Deno.rename(imgPath, imgPath + '.old') : undefined;
  } catch (e) {
    if (times > 0) {
      console.error(`Failed to create note for ${note.spelling}. Trying ${times - 1} more times.`)
      await attemptPush(note, times - 1);
    } else {
      console.error(`Failed to create note for ${note.spelling}. Please see error below.`)
      console.error(e);
    }
  }
}

// Read wordlist
async function readWordlist(): Promise<CardDescriptor[]> {
    const text = await Deno.readTextFile(WORDLIST);
    const rows = parse(text, {
        separator: '\t', skipFirstRow: false
    })
    return rows.map(([ctx, spelling, reading, definition]) => (
        {ctx, spelling, reading, definition, image: undefined}));
}

// open images directory and sort by ascending
async function imageFilenames(): Promise<string[]> {
    const res: string[] = [];
    for await (const entry of Deno.readDir(IMAGES)) {
        if (entry.isFile && entry.name.toLowerCase().endsWith('png')) {
            res.push(entry.name);
        }
    }
    return res.sort((a, b) => a.localeCompare(b));
}

// link every word to an image, warn if quantity is mismatched
function linkImgsToCards(cards: CardDescriptor[], filenames: string[]): CardDescriptor[] {
    if (cards.length != filenames.length) {
        console.error("The number of images is different from the number of words.")
        Deno.exit(2);
    }
    return cards.map((c, i) => ({...c, image: filenames[i]}))
}


