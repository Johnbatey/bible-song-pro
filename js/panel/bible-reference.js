/* Bible reference parsing and search resolution for the control panel.
 *
 * Ported from Bible Song Pro Studio's scripture-reference.cjs and the spoken
 * reference grammar in live-scripture-parser.cjs. Browser-safe classic script:
 * no Node APIs, exposes window.BSPBibleRef.
 */
(function (root) {
  'use strict';

  const ALL_BOOKS = [
  { name: 'Genesis', abbrev: ['Gen', 'Ge', 'Gn', 'Genèse'], chapters: 50 },
  { name: 'Exodus', abbrev: ['Exod', 'Ex', 'Exo', 'Exode', 'Éxodo'], chapters: 40 },
  { name: 'Leviticus', abbrev: ['Lev', 'Le', 'Lv', 'Lévitique', 'Levítico'], chapters: 27 },
  { name: 'Numbers', abbrev: ['Num', 'Nu', 'Nm', 'Nb', 'Nombres', 'Números'], chapters: 36 },
  { name: 'Deuteronomy', abbrev: ['Deut', 'Dt', 'De', 'Deutéronome', 'Deuteronomio'], chapters: 34 },
  { name: 'Joshua', abbrev: ['Josh', 'Jos', 'Jsh', 'Josué'], chapters: 24 },
  { name: 'Judges', abbrev: ['Judg', 'Jg', 'Jdgs', 'Juges', 'Jueces'], chapters: 21 },
  { name: 'Ruth', abbrev: ['Rth', 'Ru', 'Rut'], chapters: 4 },
  { name: '1 Samuel', abbrev: ['1 Sam', '1Sam', '1 Sm', '1Sm', '1 Sa', 'I Sam', 'ISam'], chapters: 31 },
  { name: '2 Samuel', abbrev: ['2 Sam', '2Sam', '2 Sm', '2Sm', '2 Sa', 'II Sam', 'IISam'], chapters: 24 },
  { name: '1 Kings', abbrev: ['1 Kgs', '1Kgs', '1 Ki', '1Ki', 'I Kgs', 'IKgs', '1 Rois', '1 Reyes'], chapters: 22 },
  { name: '2 Kings', abbrev: ['2 Kgs', '2Kgs', '2 Ki', '2Ki', 'II Kgs', 'IIKgs', '2 Rois', '2 Reyes'], chapters: 25 },
  { name: '1 Chronicles', abbrev: ['1 Chr', '1Chr', '1 Chron', '1Chron', 'I Chr', 'IChr', '1 Chroniques', '1 Crónicas'], chapters: 29 },
  { name: '2 Chronicles', abbrev: ['2 Chr', '2Chr', '2 Chron', '2Chron', 'II Chr', 'IIChr', '2 Chroniques', '2 Crónicas'], chapters: 36 },
  { name: 'Ezra', abbrev: ['Ezr', 'Ez', 'Esdras'], chapters: 10 },
  { name: 'Nehemiah', abbrev: ['Neh', 'Ne', 'Néhémie', 'Nehemías'], chapters: 13 },
  { name: 'Esther', abbrev: ['Esth', 'Es', 'Est', 'Ester'], chapters: 10 },
  { name: 'Job', abbrev: ['Jb'], chapters: 42 },
  { name: 'Psalms', abbrev: ['Ps', 'Psalm', 'Psa', 'Psm', 'Pss', 'Psaumes', 'Salmos'], chapters: 150 },
  { name: 'Proverbs', abbrev: ['Prov', 'Pr', 'Pro', 'Proverbes', 'Proverbios'], chapters: 31 },
  { name: 'Ecclesiastes', abbrev: ['Eccl', 'Ecc', 'Ec', 'Qoh', 'Ecclésiaste', 'Eclesiastés'], chapters: 12 },
  { name: 'Song of Solomon', abbrev: ['Song', 'SoS', 'SS', 'Cant', 'Cantique des Cantiques', 'Cantique', 'Cantar de Los Cantares'], chapters: 8 },
  { name: 'Isaiah', abbrev: ['Isa', 'Is', 'Isai', 'Ésaïe', 'Isaías'], chapters: 66 },
  { name: 'Jeremiah', abbrev: ['Jer', 'Je', 'Jr', 'Jérémie', 'Jeremías'], chapters: 52 },
  { name: 'Lamentations', abbrev: ['Lam', 'La', 'Lamentaciones'], chapters: 5 },
  { name: 'Ezekiel', abbrev: ['Ezek', 'Eze', 'Ezk', 'Ézéchiel', 'Ezequiel'], chapters: 48 },
  { name: 'Daniel', abbrev: ['Dan', 'Da', 'Dn'], chapters: 12 },
  { name: 'Hosea', abbrev: ['Hos', 'Ho', 'Osée', 'Oseas'], chapters: 14 },
  { name: 'Joel', abbrev: ['Jl'], chapters: 3 },
  { name: 'Amos', abbrev: ['Am'], chapters: 9 },
  { name: 'Obadiah', abbrev: ['Obad', 'Ob', 'Abdias'], chapters: 1 },
  { name: 'Jonah', abbrev: ['Jon', 'Jnh', 'Jonas'], chapters: 4 },
  { name: 'Micah', abbrev: ['Mic', 'Mi', 'Michée', 'Miqueas'], chapters: 7 },
  { name: 'Nahum', abbrev: ['Nah', 'Na'], chapters: 3 },
  { name: 'Habakkuk', abbrev: ['Hab', 'Hb', 'Habacuc'], chapters: 3 },
  { name: 'Zephaniah', abbrev: ['Zeph', 'Zep', 'Zp', 'Sophonie', 'Sofonías'], chapters: 3 },
  { name: 'Haggai', abbrev: ['Hag', 'Hg', 'Aggée', 'Hageo'], chapters: 2 },
  { name: 'Zechariah', abbrev: ['Zech', 'Zec', 'Zc', 'Zacharie', 'Zacarías'], chapters: 14 },
  { name: 'Malachi', abbrev: ['Mal', 'Ml', 'Malachie', 'Malaquías'], chapters: 4 },
  { name: 'Matthew', abbrev: ['Matt', 'Mt', 'Matthieu', 'San Mateo', 'Mateo'], chapters: 28 },
  { name: 'Mark', abbrev: ['Mk', 'Mrk', 'Marc', 'Marcos'], chapters: 16 },
  { name: 'Luke', abbrev: ['Lk', 'Lu', 'Luc', 'San Lucas', 'Lucas'], chapters: 24 },
  { name: 'John', abbrev: ['Jn', 'Jhn', 'Joh', 'Jean', 'Juan'], chapters: 21 },
  { name: 'Acts', abbrev: ['Act', 'Actes', 'Hechos'], chapters: 28 },
  { name: 'Romans', abbrev: ['Rom', 'Ro', 'Rm', 'Romains', 'Romanos'], chapters: 16 },
  { name: '1 Corinthians', abbrev: ['1 Cor', '1Cor', '1 Co', '1Co', 'I Cor', 'ICor', '1 Corinthiens', '1 Corintios'], chapters: 16 },
  { name: '2 Corinthians', abbrev: ['2 Cor', '2Cor', '2 Co', '2Co', 'II Cor', 'IICor', '2 Corinthiens', '2 Corintios'], chapters: 13 },
  { name: 'Galatians', abbrev: ['Gal', 'Ga', 'Galates', 'Gálatas'], chapters: 6 },
  { name: 'Ephesians', abbrev: ['Eph', 'Ep', 'Éphésiens', 'Efesios'], chapters: 6 },
  { name: 'Philippians', abbrev: ['Phil', 'Php', 'Phili', 'Philippiens', 'Filipenses'], chapters: 4 },
  { name: 'Colossians', abbrev: ['Col', 'Co', 'Colossiens', 'Colosenses'], chapters: 4 },
  { name: '1 Thessalonians', abbrev: ['1 Thess', '1Thess', '1 Th', '1Th', 'I Thess', 'IThess', '1 Thessaloniciens', '1 Thessalonicien', '1 Tesalonicenses'], chapters: 5 },
  { name: '2 Thessalonians', abbrev: ['2 Thess', '2Thess', '2 Th', '2Th', 'II Thess', 'IIThess', '2 Thessaloniciens', '2 Thessalonicien', '2 Tesalonicenses'], chapters: 3 },
  { name: '1 Timothy', abbrev: ['1 Tim', '1Tim', '1 Ti', '1Ti', 'I Tim', 'ITim', '1 Timothée', '1 Timoteo'], chapters: 6 },
  { name: '2 Timothy', abbrev: ['2 Tim', '2Tim', '2 Ti', '2Ti', 'II Tim', 'IITim', '2 Timothée', '2 Timoteo'], chapters: 4 },
  { name: 'Titus', abbrev: ['Tit', 'Ti', 'Tite', 'Tito'], chapters: 3 },
  { name: 'Philemon', abbrev: ['Philem', 'Phm', 'Pm', 'Filemón'], chapters: 1 },
  { name: 'Hebrews', abbrev: ['Heb', 'He', 'Hébreux', 'Hebreos'], chapters: 13 },
  { name: 'James', abbrev: ['Jas', 'Jm', 'Jacques', 'Santiago'], chapters: 5 },
  { name: '1 Peter', abbrev: ['1 Pet', '1Pet', '1 Pe', '1Pe', 'I Pet', 'IPet', '1 Pierre', '1 Pedro'], chapters: 5 },
  { name: '2 Peter', abbrev: ['2 Pet', '2Pet', '2 Pe', '2Pe', 'II Pet', 'IIPet', '2 Pierre', '2 Pedro'], chapters: 3 },
  { name: '1 John', abbrev: ['1 Jn', '1Jn', '1 Joh', '1Joh', 'I Jn', 'IJn', '1 Jean', '1 Juan'], chapters: 5 },
  { name: '2 John', abbrev: ['2 Jn', '2Jn', '2 Joh', '2Joh', 'II Jn', 'IJn2', '2 Jean', '2 Juan'], chapters: 1 },
  { name: '3 John', abbrev: ['3 Jn', '3Jn', '3 Joh', '3Joh', 'III Jn', 'IIIJn', '3 Jean', '3 Juan'], chapters: 1 },
  { name: 'Jude', abbrev: ['Jud', 'Judas'], chapters: 1 },
  { name: 'Revelation', abbrev: ['Rev', 'Re', 'Rv', 'Apocalypse', 'Apocalipsis'], chapters: 22 },
];

  const BOOK_CHAPTERS = {};
  ALL_BOOKS.forEach((book) => { BOOK_CHAPTERS[book.name] = book.chapters; });

  /* Verses per chapter, so a reference past the end of a chapter is refused
     instead of naming a verse that does not exist. These are the King James
     counts, chapter for chapter, because the King James is the only translation
     the panel bundles. A translation imported later may number its verses
     differently, so the panel takes a refused reference when the loaded version
     actually has it (parseReferenceLoose plus bibleReferenceHasVerses). */
  const BOOK_VERSE_COUNTS = {
  'Genesis': [31, 25, 24, 26, 32, 22, 24, 22, 29, 32, 32, 20, 18, 24, 21, 16, 27, 33, 38, 18, 34, 24, 20, 67, 34, 35, 46, 22, 35, 43, 55, 32, 20, 31, 29, 43, 36, 30, 23, 23, 57, 38, 34, 34, 28, 34, 31, 22, 33, 26],
  'Exodus': [22, 25, 22, 31, 23, 30, 25, 32, 35, 29, 10, 51, 22, 31, 27, 36, 16, 27, 25, 26, 36, 31, 33, 18, 40, 37, 21, 43, 46, 38, 18, 35, 23, 35, 35, 38, 29, 31, 43, 38],
  'Leviticus': [17, 16, 17, 35, 19, 30, 38, 36, 24, 20, 47, 8, 59, 57, 33, 34, 16, 30, 37, 27, 24, 33, 44, 23, 55, 46, 34],
  'Numbers': [54, 34, 51, 49, 31, 27, 89, 26, 23, 36, 35, 16, 33, 45, 41, 50, 13, 32, 22, 29, 35, 41, 30, 25, 18, 65, 23, 31, 40, 16, 54, 42, 56, 29, 34, 13],
  'Deuteronomy': [46, 37, 29, 49, 33, 25, 26, 20, 29, 22, 32, 32, 18, 29, 23, 22, 20, 22, 21, 20, 23, 30, 25, 22, 19, 19, 26, 68, 29, 20, 30, 52, 29, 12],
  'Joshua': [18, 24, 17, 24, 15, 27, 26, 35, 27, 43, 23, 24, 33, 15, 63, 10, 18, 28, 51, 9, 45, 34, 16, 33],
  'Judges': [36, 23, 31, 24, 31, 40, 25, 35, 57, 18, 40, 15, 25, 20, 20, 31, 13, 31, 30, 48, 25],
  'Ruth': [22, 23, 18, 22],
  '1 Samuel': [28, 36, 21, 22, 12, 21, 17, 22, 27, 27, 15, 25, 23, 52, 35, 23, 58, 30, 24, 42, 15, 23, 29, 22, 44, 25, 12, 25, 11, 31, 13],
  '2 Samuel': [27, 32, 39, 12, 25, 23, 29, 18, 13, 19, 27, 31, 39, 33, 37, 23, 29, 33, 43, 26, 22, 51, 39, 25],
  '1 Kings': [53, 46, 28, 34, 18, 38, 51, 66, 28, 29, 43, 33, 34, 31, 34, 34, 24, 46, 21, 43, 29, 53],
  '2 Kings': [18, 25, 27, 44, 27, 33, 20, 29, 37, 36, 21, 21, 25, 29, 38, 20, 41, 37, 37, 21, 26, 20, 37, 20, 30],
  '1 Chronicles': [54, 55, 24, 43, 26, 81, 40, 40, 44, 14, 47, 40, 14, 17, 29, 43, 27, 17, 19, 8, 30, 19, 32, 31, 31, 32, 34, 21, 30],
  '2 Chronicles': [17, 18, 17, 22, 14, 42, 22, 18, 31, 19, 23, 16, 22, 15, 19, 14, 19, 34, 11, 37, 20, 12, 21, 27, 28, 23, 9, 27, 36, 27, 21, 33, 25, 33, 27, 23],
  'Ezra': [11, 70, 13, 24, 17, 22, 28, 36, 15, 44],
  'Nehemiah': [11, 20, 32, 23, 19, 19, 73, 18, 38, 39, 36, 47, 31],
  'Esther': [22, 23, 15, 17, 14, 14, 10, 17, 32, 3],
  'Job': [22, 13, 26, 21, 27, 30, 21, 22, 35, 22, 20, 25, 28, 22, 35, 22, 16, 21, 29, 29, 34, 30, 17, 25, 6, 14, 23, 28, 25, 31, 40, 22, 33, 37, 16, 33, 24, 41, 30, 24, 34, 17],
  'Psalms': [6, 12, 8, 8, 12, 10, 17, 9, 20, 18, 7, 8, 6, 7, 5, 11, 15, 50, 14, 9, 13, 31, 6, 10, 22, 12, 14, 9, 11, 12, 24, 11, 22, 22, 28, 12, 40, 22, 13, 17, 13, 11, 5, 26, 17, 11, 9, 14, 20, 23, 19, 9, 6, 7, 23, 13, 11, 11, 17, 12, 8, 12, 11, 10, 13, 20, 7, 35, 36, 5, 24, 20, 28, 23, 10, 12, 20, 72, 13, 19, 16, 8, 18, 12, 13, 17, 7, 18, 52, 17, 16, 15, 5, 23, 11, 13, 12, 9, 9, 5, 8, 28, 22, 35, 45, 48, 43, 13, 31, 7, 10, 10, 9, 8, 18, 19, 2, 29, 176, 7, 8, 9, 4, 8, 5, 6, 5, 6, 8, 8, 3, 18, 3, 3, 21, 26, 9, 8, 24, 13, 10, 7, 12, 15, 21, 10, 20, 14, 9, 6],
  'Proverbs': [33, 22, 35, 27, 23, 35, 27, 36, 18, 32, 31, 28, 25, 35, 33, 33, 28, 24, 29, 30, 31, 29, 35, 34, 28, 28, 27, 28, 27, 33, 31],
  'Ecclesiastes': [18, 26, 22, 16, 20, 12, 29, 17, 18, 20, 10, 14],
  'Song of Solomon': [17, 17, 11, 16, 16, 13, 13, 14],
  'Isaiah': [31, 22, 26, 6, 30, 13, 25, 22, 21, 34, 16, 6, 22, 32, 9, 14, 14, 7, 25, 6, 17, 25, 18, 23, 12, 21, 13, 29, 24, 33, 9, 20, 24, 17, 10, 22, 38, 22, 8, 31, 29, 25, 28, 28, 25, 13, 15, 22, 26, 11, 23, 15, 12, 17, 13, 12, 21, 14, 21, 22, 11, 12, 19, 12, 25, 24],
  'Jeremiah': [19, 37, 25, 31, 31, 30, 34, 22, 26, 25, 23, 17, 27, 22, 21, 21, 27, 23, 15, 18, 14, 30, 40, 10, 38, 24, 22, 17, 32, 24, 40, 44, 26, 22, 19, 32, 21, 28, 18, 16, 18, 22, 13, 30, 5, 28, 7, 47, 39, 46, 64, 34],
  'Lamentations': [22, 22, 66, 22, 22],
  'Ezekiel': [28, 10, 27, 17, 17, 14, 27, 18, 11, 22, 25, 28, 23, 23, 8, 63, 24, 32, 14, 49, 32, 31, 49, 27, 17, 21, 36, 26, 21, 26, 18, 32, 33, 31, 15, 38, 28, 23, 29, 49, 26, 20, 27, 31, 25, 24, 23, 35],
  'Daniel': [21, 49, 30, 37, 31, 28, 28, 27, 27, 21, 45, 13],
  'Hosea': [11, 23, 5, 19, 15, 11, 16, 14, 17, 15, 12, 14, 16, 9],
  'Joel': [20, 32, 21],
  'Amos': [15, 16, 15, 13, 27, 14, 17, 14, 15],
  'Obadiah': [21],
  'Jonah': [17, 10, 10, 11],
  'Micah': [16, 13, 12, 13, 15, 16, 20],
  'Nahum': [15, 13, 19],
  'Habakkuk': [17, 20, 19],
  'Zephaniah': [18, 15, 20],
  'Haggai': [15, 23],
  'Zechariah': [21, 13, 10, 14, 11, 15, 14, 23, 17, 12, 17, 14, 9, 21],
  'Malachi': [14, 17, 18, 6],
  'Matthew': [25, 23, 17, 25, 48, 34, 29, 34, 38, 42, 30, 50, 58, 36, 39, 28, 27, 35, 30, 34, 46, 46, 39, 51, 46, 75, 66, 20],
  'Mark': [45, 28, 35, 41, 43, 56, 37, 38, 50, 52, 33, 44, 37, 72, 47, 20],
  'Luke': [80, 52, 38, 44, 39, 49, 50, 56, 62, 42, 54, 59, 35, 35, 32, 31, 37, 43, 48, 47, 38, 71, 56, 53],
  'John': [51, 25, 36, 54, 47, 71, 53, 59, 41, 42, 57, 50, 38, 31, 27, 33, 26, 40, 42, 31, 25],
  'Acts': [26, 47, 26, 37, 42, 15, 60, 40, 43, 48, 30, 25, 52, 28, 41, 40, 34, 28, 41, 38, 40, 30, 35, 27, 27, 32, 44, 31],
  'Romans': [32, 29, 31, 25, 21, 23, 25, 39, 33, 21, 36, 21, 14, 23, 33, 27],
  '1 Corinthians': [31, 16, 23, 21, 13, 20, 40, 13, 27, 33, 34, 31, 13, 40, 58, 24],
  '2 Corinthians': [24, 17, 18, 18, 21, 18, 16, 24, 15, 18, 33, 21, 14],
  'Galatians': [24, 21, 29, 31, 26, 18],
  'Ephesians': [23, 22, 21, 32, 33, 24],
  'Philippians': [30, 30, 21, 23],
  'Colossians': [29, 23, 25, 18],
  '1 Thessalonians': [10, 20, 13, 18, 28],
  '2 Thessalonians': [12, 17, 18],
  '1 Timothy': [20, 15, 16, 16, 25, 21],
  '2 Timothy': [18, 26, 17, 22],
  'Titus': [16, 15, 15],
  'Philemon': [25],
  'Hebrews': [14, 18, 19, 16, 14, 20, 28, 13, 28, 39, 40, 29, 25],
  'James': [27, 26, 18, 17, 20],
  '1 Peter': [25, 25, 22, 19, 14],
  '2 Peter': [21, 22, 18],
  '1 John': [10, 29, 24, 21, 21],
  '2 John': [13],
  '3 John': [14],
  'Jude': [25],
  'Revelation': [20, 29, 22, 11, 14, 17, 17, 13, 21, 11, 19, 17, 18, 20, 8, 21, 18, 24, 21, 15, 27, 21],
  };

  const EXTRA_BOOK_ALIASES = {
  Genesis: ['genese', 'jenesis', 'oriki', 'genisis'],
  Exodus: ['exodo', 'exode', 'eksodu', 'ekisodu'],
  Leviticus: ['levitico', 'levitique', 'lefiti', 'lefitiku', 'leave it to us', 'leviticas', 'levitic'],
  Numbers: ['number', 'nums', 'numeros', 'nombres', 'numeri', 'nomba'],
  Deuteronomy: ['deuteronomio', 'deuteronome', 'detronome', 'ditaronomy', 'ditronomy', 'diuteronomi', 'deuteronomi', 'dutronomy', 'due to ronald me', 'due teronomy'],
  Joshua: ['josue', 'joshua', 'josua'],
  Judges: ['jueces', 'juges', 'george', 'georges', 'george s', 'adajo', 'onidajo'],
  Ruth: ['rut', 'routes', 'roots', 'root', 'ruutu'],
  Psalms: ['salmo', 'salmos', 'psaume', 'psaumes', 'salm', 'salms', 'sams', 'sam', 'saamu', 'saam', 'psam', 'psams', 'sama', 'sums', 'some'],
  Proverbs: ['proverbios', 'proverbes', 'owe', 'proverb'],
  Ecclesiastes: ['eclesiastes', 'ecclesiaste', 'ecclesia sees', 'ectilestiasthesis', 'ecclessiastes', 'ecclisiastes', 'oniwaasu', 'oniwasu', 'ecclesiast', 'a classy astiz'],
  'Song of Solomon': ['song of songs', 'songs', 'cantares', 'cantar de los cantares', 'cantique des cantiques', 'cantique', 'orin solomoni', 'orin solomon', 'canticles'],
  Isaiah: ['isaias', 'esaie', 'isaiah', 'woli isaiah', 'isaya'],
  Jeremiah: ['jeremias', 'jeremie', 'jerry maya', 'jerry mayaw', 'jerry mayer', 'jeremiya', 'jeremaya'],
  Lamentations: ['lamentaciones', 'lamentation', 'orin aron', 'ekun jeremiah'],
  Ezekiel: ['ezequiel', 'ezechiel', 'esekieli', 'ezekieli'],
  Daniel: ['danieli', 'daniyel'],
  Hosea: ['oseas', 'osee', 'hoseya', 'hoshea'],
  Joel: ['joeli'],
  Amos: ['amosi'],
  Obadiah: ['abdias', 'obadiya'],
  Jonah: ['jonas', 'jona'],
  Micah: ['miqueas', 'michee', 'mika'],
  Nahum: ['nahumu'],
  Habakkuk: ['habacuc', 'abaco', 'abacu', 'abacuk', 'ababkuk', 'abraco', 'abracu', 'abracul', 'abacouk', 'abacog', 'abacogue', 'abacuum', 'habakuku', 'abakuk', 'how back hook', 'have a cook'],
  Zephaniah: ['sofonias', 'sophonie', 'ziphaniah', 'zi fania', 'ziffanai', 'sefania', 'zefaniya'],
  Haggai: ['hagai', 'haggaye', 'agee', 'hageo', 'haggai'],
  Zechariah: ['zacarías', 'zacarias', 'zacharie', 'zekariya', 'sechariah'],
  Malachi: ['malachie', 'malaquias', 'malaki', 'malakai'],
  Matthew: ['mateo', 'matthieu', 'mathieu', 'mathew', 'matiu', 'matyu', 'mathews'],
  Mark: ['marcos', 'marc', 'marke', 'maku'],
  Luke: ['lucas', 'luc', 'lukee', 'luku'],
  John: ['juan', 'jean', 'jhon', 'johanu'],
  Acts: ['hechos', 'actes', 'acts of apostles', 'ise awon aposteli', 'aposteli'],
  Romans: ['romanos', 'romains', 'romance', 'arokolu', 'ara romu', 'romu'],
  '1 Corinthians': ['corinthians', '1 corintios', 'primer corintios', '1 corinthiens', 'premier corinthiens', 'corinthians 1', '1st corinthians', 'first corinthians', '1st cor', 'first cor', 'ara korinti kinni', 'korinti kinni', 'korinti kini'],
  '2 Corinthians': ['2 corintios', 'segundo corintios', '2 corinthiens', 'deuxieme corinthiens', 'corinthians 2', '2nd corinthians', 'second corinthians', '2nd cor', 'second cor', 'ara korinti keji', 'korinti keji'],
  Galatians: ['galates', 'galatas', 'ara galatia', 'galatia', 'collations', 'collatians', 'glacians'],
  Ephesians: ['ephesiens', 'efesios', 'ara efesu', 'efesu', 'effusions', 'fusions'],
  Philippians: ['philippiens', 'filipenses', 'ara filipi', 'filipi', 'philipians', 'flipians', 'philipia', 'flip ya'],
  Colossians: ['colossiens', 'colosenses', 'ara kolose', 'kolose', 'collisions', 'collosians'],
  '1 Thessalonians': ['thesalonians', 'thessalonia', 'tesalonia', 'thessaloniciens 1', 'tesalonicenses 1', '1st thessalonians', 'first thessalonians', '1st thess', 'first thess', 'ara tesalonika kinni', 'tesalonika kinni'],
  '2 Thessalonians': ['2 thessalonians', 'thessaloniciens 2', 'tesalonicenses 2', '2nd thessalonians', 'second thessalonians', '2nd thess', 'second thess', 'ara tesalonika keji', 'tesalonika keji'],
  '1 Timothy': ['timoti', 'timoteo 1', '1er timothee', '1st timothy', 'first timothy', '1st tim', 'first tim', 'timoti kinni', 'timoti kini'],
  '2 Timothy': ['timoteo 2', '2e timothee', '2nd timothy', 'second timothy', '2nd tim', 'second tim', 'timoti keji'],
  Titus: ['titus', 'tight us', 'tightest', 'tytus', 'tightos', 'title', 'titers', 'titous', 'tight as', 'tite', 'tito', 'titu', 'tightis', 'tightist'],
  Philemon: ['philemon', 'filemon', 'fill him on', 'file a month', 'philimon', 'fylemon', 'file him on', 'filimoni', 'fill a mon'],
  Hebrews: ['hebreux', 'hebreos', 'awon heberu', 'heberu'],
  James: ['jacques', 'santiago', 'jakobu', 'jakob'],
  '1 Peter': ['1 pedro', 'primer pedro', '1 pierre', 'premier pierre', 'peter 1', '1st peter', 'first peter', '1st pet', 'first pet', 'peteru kinni', 'peteru kini'],
  '2 Peter': ['2 pedro', 'segundo pedro', '2 pierre', 'deuxieme pierre', 'peter 2', '2nd peter', 'second peter', '2nd pet', 'second pet', 'peteru keji'],
  '1 John': ['1 juan', 'primer juan', '1 jean', 'premier jean', 'john 1', '1st john', 'first john', '1st jn', 'first jn', 'johanu kinni', 'johanu kini'],
  '2 John': ['2 juan', 'segundo juan', '2 jean', 'deuxieme jean', 'john 2', '2nd john', 'second john', '2nd jn', 'second jn', 'johanu keji'],
  '3 John': ['3 juan', 'tercer juan', '3 jean', 'troisieme jean', 'john 3', '3rd john', 'third john', '3rd jn', 'third jn', 'johanu keta'],
  Jude: ['judas', 'juda'],
  Revelation: ['revelations', 'apocalipsis', 'apocalypse', 'ifihan', 'revelation of john'],
  '1 Samuel': ['primer samuel', 'premier samuel', 'samuel 1', '1st samuel', 'first samuel', '1st sam', 'first sam', 'samuel kinni', 'samuel kini', 'sameli kinni', 'sameli kini'],
  '2 Samuel': ['segundo samuel', 'deuxieme samuel', 'samuel 2', '2nd samuel', 'second samuel', '2nd sam', 'second sam', 'samuel keji', 'sameli keji'],
  '1 Kings': ['1 reyes', 'primer reyes', '1 rois', 'premier rois', 'kings 1', '1st kings', 'first kings', '1st kgs', 'first kgs', 'awon oba kinni', 'oba kinni', 'oba kini'],
  '2 Kings': ['2 reyes', 'segundo reyes', '2 rois', 'deuxieme rois', 'kings 2', '2nd kings', 'second kings', '2nd kgs', 'second kgs', 'awon oba keji', 'oba keji'],
  '1 Chronicles': ['1 cronicas', 'primer cronicas', '1 chroniques', 'premier chroniques', 'chronicles 1', '1st chronicles', 'first chronicles', '1st chron', 'first chron', 'kronika kinni', 'kronika kini'],
  '2 Chronicles': ['2 cronicas', 'segundo cronicas', '2 chroniques', 'deuxieme chroniques', 'chronicles 2', '2nd chronicles', 'second chronicles', '2nd chron', 'second chron', 'kronika keji'],
};


  /* Accent-driven mishearings: the shapes a book name takes when a model
     hears it through a strong accent — dropped or added syllables, th heard
     as t or d, v heard as f, vowels flattened. They are added after the
     canonical names and the existing aliases, so a real name always wins;
     these only help a misheard one land on the right book. */
  const ACCENT_MISHEARINGS = {
    Genesis: ['genisis', 'genises', 'genasis', 'genisus', 'genessis', 'gensis', 'genisi', 'genese', 'gennesis'],
    Exodus: ['exodous', 'exudos', 'exodas', 'exsodus', 'exordus', 'exoduce', 'exoduz', 'exoter', 'exodis', 'exoduss'],
    Leviticus: ['levitikus', 'liviticus', 'leviticas', 'levitic', 'lefiticus', 'levitucus', 'levitico', 'leviticos', 'levitickus'],
    Numbers: ['numbas', 'nummers', 'nombers', 'numbres', 'numba', 'nombas', 'numpers', 'numburs', 'numbaz'],
    Deuteronomy: ['deuteronomi', 'deuteronomie', 'deutronomy', 'duteronomy', 'deuteronomiy', 'diuteronomi', 'detronome', 'deuteronomiya', 'dutronomy', 'deuteronomis'],
    Joshua: ['joshuah', 'joshwa', 'josua', 'joshya', 'joshoua', 'joshuwa', 'joshue', 'joshuaa', 'joshway', 'joshuar'],
    Judges: ['judgis', 'judjes', 'judgess', 'jujes', 'jadges', 'jodges', 'judgez', 'judgies', 'judgiz'],
    Ruth: ['ruthe', 'rooth', 'ruuth', 'roothe', 'routh', 'rute', 'ruut', 'ruthh', 'ruthie'],
    '1 Samuel': ['1st samuel', 'first samuel', 'one samuel', 'samwel', 'samuell', 'samule', 'samual', 'samiuel', 'samuel 1', '1 samuell'],
    '2 Samuel': ['2nd samuel', 'second samuel', 'two samuel', 'samwel 2', 'samuell 2', 'samule 2', 'samual 2', 'samuel 2', '2 samuell', 'samiuel 2'],
    '1 Kings': ['1st kings', 'first kings', 'one kings', 'kings 1', 'king 1', 'kins 1', 'kingss 1', 'kinks 1', '1 kins', '1 king'],
    '2 Kings': ['2nd kings', 'second kings', 'two kings', 'kings 2', 'king 2', 'kins 2', 'kingss 2', 'kinks 2', '2 kins', '2 king'],
    '1 Chronicles': ['1st chronicles', 'first chronicles', 'one chronicles', 'chronicles 1', 'cronicles', 'kronikles', 'chronicels', 'cronicals', 'chronicals', 'cronicles 1'],
    '2 Chronicles': ['2nd chronicles', 'second chronicles', 'two chronicles', 'chronicles 2', 'cronicles 2', 'kronikles 2', 'chronicels 2', 'cronicals 2', 'chronicals 2', '2 cronicles'],
    Ezra: ['ezrah', 'esra', 'ezera', 'esdras', 'ezraa', 'ezraah', 'ezra 1', 'esraa'],
    Nehemiah: ['nehemia', 'nehemyah', 'nehemiya', 'nehemiahh', 'nehemiaa', 'nehemiyaa'],
    Esther: ['ester', 'hester', 'estha', 'esthur', 'estherh'],
    Job: ['jobe', 'joab', 'jobbe', 'jobh', 'jobee'],
    Psalms: ['salms', 'psams', 'sams', 'salmos', 'psalmo', 'salmo', 'salm', 'saam', 'sam'],
    Proverbs: ['proberbs', 'provers', 'proverb', 'proverbes', 'provabs', 'proverbss'],
    Ecclesiastes: ['ecclesiates', 'ecclesiastis', 'ecclesiaste', 'ecclesiastees', 'eclesiastes', 'ecclesiast', 'ecclessiastes', 'ecclisiastes'],
    'Song of Solomon': ['song of songs', 'songs of solomon', 'song of salomon', 'song of soloman', 'song of solomen', 'canticles'],
    Isaiah: ['isiah', 'isaias', 'isaya', 'isaia', 'isayah', 'isaiahh', 'isaiha', 'isaiya'],
    Jeremiah: ['jeremia', 'jeremiyah', 'jeremiya', 'jeremias', 'jeremaya', 'jeremya'],
    Lamentations: ['lamentation', 'lamentacions', 'lamentashuns', 'lamentationes'],
    Ezekiel: ['ezekial', 'ezequiel', 'ezekieli', 'ezekyel'],
    Daniel: ['daniyel', 'danieli'],
    Hosea: ['hoshea', 'hoseya', 'oseas'],
    Joel: ['joell', 'joeli'],
    Amos: ['amosi', 'ammos'],
    Obadiah: ['obadia', 'obadiya', 'abdias'],
    Jonah: ['jona', 'jonas'],
    Micah: ['mica', 'mika', 'michee', 'miqueas'],
    Nahum: ['nahumu', 'naum'],
    Habakkuk: ['habakuk', 'habacuc', 'habacuk'],
    Zephaniah: ['zefania', 'zephania', 'zephaniyah'],
    Haggai: ['hagai', 'hageo', 'haggaye'],
    Zechariah: ['zecharia', 'zekariya', 'zacarias'],
    Malachi: ['malaki', 'malakai', 'malachie', 'malaquias'],
    Matthew: ['mathew', 'mathews', 'matiu', 'mateo', 'matthieu'],
    Mark: ['marke', 'marcos', 'marc'],
    Luke: ['lukee', 'lucas', 'luc'],
    John: ['jhon', 'juan', 'jean', 'johanu'],
    Acts: ['actes', 'hechos'],
    Romans: ['romance', 'romanos', 'romains'],
    '1 Corinthians': ['first corinthians', '1 corintios', '1 corinthiens', 'corinthians 1', '1 cor', 'korinti kinni', '1 corinthian', '1st corinthians', 'one corinthians', '1 corintians'],
    '2 Corinthians': ['second corinthians', '2 corintios', '2 corinthiens', 'corinthians 2', '2 cor', 'korinti keji', '2 corinthian', '2nd corinthians', 'two corinthians', '2 corintians'],
    Galatians: ['galations', 'galatas', 'galates', 'galatia', 'galatian', 'glacians', 'collations'],
    Ephesians: ['ephesions', 'efesios', 'ephesiens', 'ephesian', 'effusions', 'fusions'],
    Philippians: ['philipians', 'filipenses', 'philippiens', 'philippian', 'flipians', 'philipia', 'flip ya'],
    Colossians: ['colosians', 'colosenses', 'colossiens', 'colossian', 'collisions', 'collosians'],
    '1 Thessalonians': ['first thessalonians', '1 tesalonicenses', '1 thessaloniciens', 'thessalonians 1', '1 thess', 'tesalonika kinni', '1 thessalonian', '1st thessalonians', 'one thessalonians', '1 thesalonians'],
    '2 Thessalonians': ['second thessalonians', '2 tesalonicenses', '2 thessaloniciens', 'thessalonians 2', '2 thess', 'tesalonika keji', '2 thessalonian', '2nd thessalonians', 'two thessalonians', '2 thesalonians'],
    '1 Timothy': ['first timothy', '1 timoteo', '1 timothee', 'timothy 1', '1 tim', 'timoti kinni', '1 timothi', '1st timothy', 'one timothy', '1 timoti'],
    '2 Timothy': ['second timothy', '2 timoteo', '2 timothee', 'timothy 2', '2 tim', 'timoti keji', '2 timothi', '2nd timothy', 'two timothy', '2 timoti'],
    Titus: ['tito', 'tite', 'tight us', 'tightest', 'tytus', 'tightos', 'title', 'titers', 'titous', 'tight as'],
    Philemon: ['filemon', 'philimon', 'filemoni', 'fill him on', 'file a month', 'fylemon', 'file him on', 'filimoni', 'fill a mon'],
    Hebrews: ['hebreux', 'hebreos', 'heberu', 'hebrew'],
    James: ['jakobu', 'santiago', 'jacques'],
    '1 Peter': ['first peter', '1 pedro', '1 pierre', 'peter 1', '1 pet', 'peteru kinni', '1 peta', '1st peter', 'one peter', '1 piter'],
    '2 Peter': ['second peter', '2 pedro', '2 pierre', 'peter 2', '2 pet', 'peteru keji', '2 peta', '2nd peter', 'two peter', '2 piter'],
    '1 John': ['first john', '1 juan', '1 jean', 'john 1', '1 jn', 'johanu kinni', '1 jhon', '1st john', 'one john', '1 jon'],
    '2 John': ['second john', '2 juan', '2 jean', 'john 2', '2 jn', 'johanu keji', '2 jhon', '2nd john', 'two john', '2 jon'],
    '3 John': ['third john', '3 juan', '3 jean', 'john 3', '3 jn', 'johanu keta', '3 jhon', '3rd john', 'three john', '3 jon'],
    Jude: ['judas', 'juda'],
    Revelation: ['revelations', 'apocalipsis', 'apocalypse', 'ifihan', 'revelacion'],
  };

  const ORDINAL_WORDS = {
    first: '1', '1st': '1', i: '1',
    second: '2', '2nd': '2', ii: '2',
    third: '3', '3rd': '3', iii: '3',
    primera: '1', primero: '1', primer: '1',
    segunda: '2', segundo: '2',
    tercera: '3', tercero: '3',
    uno: '1', un: '1', dos: '2', tres: '3'
  };

  const CARDINAL_ORDINAL_WORDS = new Set(['uno', 'un', 'dos', 'tres']);

  function foldText(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function normalizeBookInput(value) {
    return foldText(value)
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* The same normalisation without folding diacritics, so a localized name
     whose accent carries its identity ('Jọn' is John in Igbo, 'Jon' is Jonah
     in English) is not mistaken for a different English alias. */
  function normalizeBookInputRaw(value) {
    return String(value == null ? '' : value)
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const BOOK_LOOKUP = new Map();
  const BOOK_LOOKUP_COMPACT = new Map();
  const BOOK_LOOKUP_RAW = new Map();

  function addBookAlias(alias, canonical) {
    const key = normalizeBookInput(alias);
    if (!key) return;
    if (!BOOK_LOOKUP.has(key)) BOOK_LOOKUP.set(key, canonical);
    const compact = key.replace(/\s+/g, '');
    if (compact && !BOOK_LOOKUP_COMPACT.has(compact)) BOOK_LOOKUP_COMPACT.set(compact, canonical);
    const rawKey = normalizeBookInputRaw(alias);
    if (rawKey && !BOOK_LOOKUP_RAW.has(rawKey)) BOOK_LOOKUP_RAW.set(rawKey, canonical);
  }

  ALL_BOOKS.forEach((book) => {
    addBookAlias(book.name, book.name);
    book.abbrev.forEach((alias) => addBookAlias(alias, book.name));
  });
  Object.keys(EXTRA_BOOK_ALIASES).forEach((bookName) => {
    EXTRA_BOOK_ALIASES[bookName].forEach((alias) => addBookAlias(alias, bookName));
  });
  Object.keys(ACCENT_MISHEARINGS).forEach((bookName) => {
    ACCENT_MISHEARINGS[bookName].forEach((alias) => addBookAlias(alias, bookName));
  });

  function lookupBookKey(key) {
    if (!key) return null;
    const direct = BOOK_LOOKUP.get(key);
    if (direct) return direct;
    const compact = key.replace(/\s+/g, '');
    const compactHit = BOOK_LOOKUP_COMPACT.get(compact);
    if (compactHit) return compactHit;
    const tokens = key.split(' ');
    if (tokens.length > 1 && ORDINAL_WORDS[tokens[0]]) {
      const ordinal = ORDINAL_WORDS[tokens[0]];
      const ordinalKey = [ordinal, ...tokens.slice(1)].join(' ');
      const ordinalHit = BOOK_LOOKUP.get(ordinalKey) || BOOK_LOOKUP_COMPACT.get(ordinalKey.replace(/\s+/g, ''));
      if (ordinalHit) return ordinalHit;
      if (tokens.length > 2 && !CARDINAL_ORDINAL_WORDS.has(tokens[0]) && (tokens[1] === 'de' || tokens[1] === 'del')) {
        const fillerKey = [ordinal, ...tokens.slice(2)].join(' ');
        const fillerHit = BOOK_LOOKUP.get(fillerKey) || BOOK_LOOKUP_COMPACT.get(fillerKey.replace(/\s+/g, ''));
        if (fillerHit) return fillerHit;
      }
    }
    const attached = compact.match(/^(first|second|third|1st|2nd|3rd|iii|ii|i)([a-z].*)$/);
    if (attached) {
      const attachedKey = ORDINAL_WORDS[attached[1]] + attached[2];
      const attachedHit = BOOK_LOOKUP.get(attachedKey) || BOOK_LOOKUP_COMPACT.get(attachedKey);
      if (attachedHit) return attachedHit;
    }
    return null;
  }

  let localizedLookup = null;

  function localizedBookNumbers(rawKey) {
    if (!localizedLookup) {
      localizedLookup = new Map();
      const tables = (typeof root !== 'undefined' && root && root.BSP_BIBLE_BOOK_TRANSLATIONS) || {};
      Object.keys(tables).forEach((language) => {
        const table = tables[language] || {};
        Object.keys(table).forEach((number) => {
          const key = normalizeBookInputRaw(table[number]);
          if (!key) return;
          if (!localizedLookup.has(key)) localizedLookup.set(key, new Set());
          localizedLookup.get(key).add(Number(number));
        });
      });
    }
    return localizedLookup.get(rawKey) || null;
  }

  function normalizeBookName(input) {
    if (!input) return null;
    const key = normalizeBookInput(input);
    if (!key) return null;
    const hit = lookupBookKey(key);
    if (!hit) return null;
    const rawKey = normalizeBookInputRaw(input);
    if (rawKey && rawKey !== key && !BOOK_LOOKUP_RAW.has(rawKey)) {
      const localized = localizedBookNumbers(rawKey);
      if (localized && localized.size === 1) {
        const book = ALL_BOOKS[[...localized][0] - 1];
        if (book && book.name !== hit) return book.name;
      }
    }
    return hit;
  }

  function isValidChapter(book, chapter) {
    if (!Number.isInteger(chapter) || chapter < 1) return false;
    const max = BOOK_CHAPTERS[book];
    return !max || chapter <= max;
  }

  function chapterVerseCount(book, chapter) {
    const counts = BOOK_VERSE_COUNTS[book];
    if (!counts || !Number.isInteger(chapter) || chapter < 1) return null;
    return counts[chapter - 1] || null;
  }

  /* What is past the end of the book, named the way an operator reads it:
     'John 3 has 36 verses'. Null when the range is inside the canon, and null
     for a range that is malformed rather than out of bounds — that is a
     different refusal and validateRange already makes it. */
  function rangeProblem(book, range) {
    if (!range) return null;
    const { chapterStart, chapterEnd, verseStart = null, verseEnd = null } = range;
    if (!Number.isInteger(chapterStart) || !Number.isInteger(chapterEnd)) return null;
    if (chapterStart < 1 || chapterEnd < 1) return null;
    const maxChapter = BOOK_CHAPTERS[book];
    if (maxChapter && chapterStart > maxChapter) return `${book} has ${maxChapter} chapters`;
    if (maxChapter && chapterEnd > maxChapter) return `${book} has ${maxChapter} chapters`;
    if (verseStart == null) return null;
    if (!Number.isInteger(verseStart) || verseStart < 1) return null;
    const startCount = chapterVerseCount(book, chapterStart);
    if (startCount && verseStart > startCount) return `${book} ${chapterStart} has ${startCount} verses`;
    if (verseEnd == null) return null;
    if (!Number.isInteger(verseEnd) || verseEnd < 1) return null;
    const endChapter = chapterStart === chapterEnd ? chapterStart : chapterEnd;
    const endCount = chapterVerseCount(book, endChapter);
    if (endCount && verseEnd > endCount) return `${book} ${endChapter} has ${endCount} verses`;
    return null;
  }

  // ---------------------------------------------------------------------------
  // Spoken numbers (ported from Studio's live-scripture-parser.cjs)
  // ---------------------------------------------------------------------------

  function normalizeSpeechToken(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const NUMBER_WORDS = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
    nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
    forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100
  };

  const NUMBER_ALIASES = {
    oh: 'zero', o: 'zero', first: 'one', '1st': 'one', second: 'two', '2nd': 'two',
    third: 'three', '3rd': 'three', fourth: 'four', '4th': 'four', fifth: 'five', '5th': 'five',
    won: 'one', wan: 'one', on: 'one', to: 'two', too: 'two', tu: 'two', tree: 'three',
    free: 'three', for: 'four', fore: 'four', foor: 'four', fife: 'five', fight: 'five',
    fights: 'five', sex: 'six', sicks: 'six', seek: 'six', seeks: 'six', siven: 'seven',
    ate: 'eight', eights: 'eight', eighth: 'eight', eigth: 'eight', aight: 'eight',
    nein: 'nine', tin: 'ten', tarty: 'thirty', thurty: 'thirty', foty: 'forty', fity: 'fifty',
    sixtin: 'sixteen', seventin: 'seventeen', eightin: 'eighteen', ninetin: 'nineteen',
    y: 'and', et: 'and',
    uno: 'one', una: 'one', un: 'one', primer: 'one', primero: 'one', dos: 'two',
    segundo: 'two', tres: 'three', tercero: 'three', cuatro: 'four', cuarto: 'four',
    cinco: 'five', quinto: 'five', seis: 'six', sexto: 'six', siete: 'seven',
    septimo: 'seven', octavo: 'eight', ocho: 'eight', nueve: 'nine', noveno: 'nine',
    diez: 'ten', decimo: 'ten', once: 'eleven', doce: 'twelve', trece: 'thirteen',
    catorce: 'fourteen', quince: 'fifteen', dieciseis: 'sixteen', diecisiete: 'seventeen',
    dieciocho: 'eighteen', diecinueve: 'nineteen', veinte: 'twenty',
    veintiuno: '21', veintidos: '22', veintitres: '23', veinticuatro: '24', veinticinco: '25',
    veintiseis: '26', veintisiete: '27', veintiocho: '28', veintinueve: '29',
    treinta: 'thirty', cuarenta: 'forty', cincuenta: 'fifty', sesenta: 'sixty',
    setenta: 'seventy', ochenta: 'eighty', noventa: 'ninety', cien: 'hundred', ciento: 'hundred',
    une: 'one', premiere: 'one', deux: 'two', deuxieme: 'two', seconde: 'two',
    trois: 'three', troisieme: 'three', quatre: 'four', quatrieme: 'four', cinq: 'five',
    cinquieme: 'five', sixieme: 'six', sept: 'seven', septieme: 'seven', huit: 'eight',
    huitieme: 'eight', neuf: 'nine', neuvieme: 'nine', onze: 'eleven', douze: 'twelve',
    treize: 'thirteen', quatorze: 'fourteen', seize: 'sixteen', dixsept: 'seventeen',
    'dix-sept': 'seventeen', dixhuit: 'eighteen', 'dix-huit': 'eighteen',
    dixneuf: 'nineteen', 'dix-neuf': 'nineteen', vingt: 'twenty', trente: 'thirty',
    quarante: 'forty', soixante: 'sixty', soixantedix: 'seventy', 'soixante-dix': 'seventy',
    quatrevingt: 'eighty', 'quatre-vingt': 'eighty', quatrevingtdix: 'ninety',
    'quatre-vingt-dix': 'ninety', cent: 'hundred',
    okan: 'one', kan: 'one', kini: 'one', kinni: 'one', meji: 'two', keji: 'two',
    meta: 'three', keta: 'three', merin: 'four', kerin: 'four', marun: 'five',
    karun: 'five', mefa: 'six', kefa: 'six', meje: 'seven', keje: 'seven',
    mejo: 'eight', kejo: 'eight', mesan: 'nine', kesan: 'nine', mewa: 'ten',
    kewa: 'ten', mokanla: 'eleven', mejila: 'twelve', metala: 'thirteen',
    merinla: 'fourteen', medogun: 'fifteen', merindinlogun: 'sixteen',
    metadinlogun: 'seventeen', mejidinlogun: 'eighteen', mokandinlogun: 'nineteen',
    ogun: 'twenty', ogbon: 'thirty', ogoji: 'forty', aadota: 'fifty', ogota: 'sixty',
    aadorin: 'seventy', ogorin: 'eighty', aadorun: 'ninety', ogorun: 'hundred'
  };

  const CHAPTER_MARKERS = new Set(['chapter', 'chapters', 'chap', 'ch', 'ori', 'capitulo', 'capitulos', 'cap', 'chapitre', 'chapitres']);
  const VERSE_MARKERS = new Set(['verse', 'verses', 'v', 'vs', 'ese', 'versiculo', 'versiculos', 'verso', 'versos', 'verset', 'versets', 'ver']);
  const FILLERS = new Set(['of', 'the', 'ti', 'la', 'le', 'les', 'in', 'at', 'from']);
  const RANGE_CONNECTORS = new Set(['to', 'through', 'thru', 'until', 'unto', 'and', 'ati', 'si', 'a', 'hasta', 'al', 'jusqua', 'jusqu', 'au', 'et', 'de']);

  function normalizeNumberToken(token) {
    const key = normalizeSpeechToken(token);
    return NUMBER_ALIASES[key] || key;
  }

  function expandHyphenatedNumber(token) {
    const pieces = token.split('-').filter(Boolean);
    if (pieces.length < 2) return [token];
    const out = [];
    let index = 0;
    while (index < pieces.length) {
      let matched = null;
      for (let take = pieces.length - index; take >= 1; take -= 1) {
        const candidate = pieces.slice(index, index + take).join('-');
        const resolved = NUMBER_ALIASES[candidate] || (candidate in NUMBER_WORDS ? candidate : null);
        if (resolved) { matched = { resolved, take }; break; }
      }
      if (!matched) return [token];
      out.push(matched.resolved);
      index += matched.take;
    }
    return out;
  }

  function numberPhraseValue(tokens) {
    const parts = (Array.isArray(tokens) ? tokens : String(tokens || '').split(/\s+/))
      .map(normalizeNumberToken)
      .flatMap((token) => (token.includes('-') ? expandHyphenatedNumber(token) : [token]))
      .filter((token) => token && token !== 'and')
      .map((token, index, all) => ((token === 'a' || token === 'an')
        ? (NUMBER_WORDS[all[index + 1]] === 100 ? 'one' : token)
        : token));
    if (!parts.length) return null;
    if (parts.length === 1 && /^\d+$/.test(parts[0])) {
      const value = Number(parts[0]);
      return value > 0 ? value : null;
    }
    let total = 0;
    let tens = 0;
    let unit = 0;
    for (const token of parts) {
      if (/^\d+$/.test(token)) return null;
      const value = NUMBER_WORDS[token];
      if (value === undefined) return null;
      if (value === 100) {
        total += (unit || 1) * 100;
        unit = 0;
        continue;
      }
      if (value >= 20) {
        if (tens || unit) return null;
        tens = value;
        continue;
      }
      if (unit) return null;
      unit = value;
    }
    const result = total + tens + unit;
    return result > 0 ? result : null;
  }

  function spokenNumbers(tokens) {
    const groups = [];
    let index = 0;
    while (index < tokens.length) {
      const key = normalizeSpeechToken(tokens[index]);
      if (groups.length && RANGE_CONNECTORS.has(key)) {
        groups[groups.length - 1].connector = key;
        index += 1;
        continue;
      }
      let value = null;
      let width = 0;
      for (let take = tokens.length - index; take >= 1; take -= 1) {
        if (RANGE_CONNECTORS.has(normalizeSpeechToken(tokens[index + take - 1]))) continue;
        const candidate = numberPhraseValue(tokens.slice(index, index + take));
        if (candidate !== null) { value = candidate; width = take; break; }
      }
      if (!width) return null;
      groups.push({ value, connector: null });
      index += width;
    }
    return groups;
  }

  // ---------------------------------------------------------------------------
  // Reference parsing
  // ---------------------------------------------------------------------------

  function prepareInput(raw) {
    const folded = foldText(raw)
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
    /* A dot or comma between two numbers is the chapter and verse an operator
       copies from a printed Bible ('John 3.16', 'John 3,16'). A book keeps its
       own dot — '1. Samuel' — so only a digit on both sides counts. A reference
       that already names its verse with a colon keeps its commas, because
       'John 3:16,17' is a list of verses and not chapter 3 verse 16:17. */
    let withVerseSeparator = folded;
    if (!folded.includes(':')) {
      withVerseSeparator = folded
        .replace(/(\d)\s*[.,]\s*(\d)/, '$1:$2')
        .replace(/(\d)-(\d+)\s*[.,]\s*(\d)/g, '$1-$2:$3');
    }
    return withVerseSeparator
      .replace(/[.,;!?]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function buildRangeKey(ranges) {
    return ranges.map((range) => [
      range.chapterStart,
      range.chapterEnd,
      range.verseStart == null ? '' : range.verseStart,
      range.verseEnd == null ? '' : range.verseEnd
    ].join(':')).join('|');
  }

  function validateRange(book, range) {
    if (!range) return false;
    const {
      chapterStart,
      chapterEnd,
      verseStart = null,
      verseEnd = null
    } = range;
    if (!Number.isInteger(chapterStart) || !Number.isInteger(chapterEnd)) return false;
    if (chapterStart < 1 || chapterEnd < chapterStart) return false;
    if (!isValidChapter(book, chapterStart) || !isValidChapter(book, chapterEnd)) return false;
    if (verseStart == null) {
      return verseEnd == null;
    }
    if (!Number.isInteger(verseStart) || verseStart < 1) return false;
    if (chapterStart === chapterEnd) {
      if (verseEnd != null) {
        if (!Number.isInteger(verseEnd) || verseEnd < verseStart) return false;
      }
    } else if (verseEnd != null) {
      if (!Number.isInteger(verseEnd) || verseEnd < 1) return false;
    }
    return rangeProblem(book, range) === null;
  }

  function formatRange(book, range) {
    const cs = range.chapterStart;
    const ce = range.chapterEnd;
    if (range.verseStart == null) {
      return cs === ce ? `${book} ${cs}` : `${book} ${cs}-${ce}`;
    }
    if (cs === ce) {
      const vs = range.verseStart;
      const ve = range.verseEnd;
      return ve != null && ve !== vs
        ? `${book} ${cs}:${vs}-${ve}`
        : `${book} ${cs}:${vs}`;
    }
    const vs = range.verseStart;
    const ve = range.verseEnd != null ? range.verseEnd : '';
    return `${book} ${cs}:${vs}-${ce}${ve !== '' ? ':' + ve : ''}`;
  }

  function formatDisplayRef(book, ranges) {
    if (ranges.length === 1) return formatRange(book, ranges[0]);
    const allSameChapter = ranges.every((r) => r.chapterStart === ranges[0].chapterStart && r.chapterEnd === ranges[0].chapterStart);
    const allSingleVerses = ranges.every((r) => r.verseStart != null && r.verseStart === r.verseEnd);
    if (allSameChapter && allSingleVerses) {
      return `${book} ${ranges[0].chapterStart}:${ranges.map((r) => r.verseStart).join(',')}`;
    }
    return ranges.map((r) => formatRange(book, r)).join(', ');
  }

  function hasRangeEnd(range) {
    if (!range) return false;
    if (range.chapterStart !== range.chapterEnd) return true;
    return range.verseStart != null && range.verseEnd != null && range.verseEnd !== range.verseStart;
  }

  function buildParsedResult({ raw, book, bookInput, ranges, hasColon, spoken, markers, outOfRange }) {
    const hasVerse = ranges.some((range) => range.verseStart != null);
    const chapterStart = Math.min.apply(null, ranges.map((range) => range.chapterStart));
    const chapterEnd = Math.max.apply(null, ranges.map((range) => range.chapterEnd));
    const verseStart = hasVerse ? ranges[0].verseStart : null;
    let verseEnd = null;
    if (hasVerse && ranges.length === 1) {
      const range = ranges[0];
      if (range.chapterStart !== range.chapterEnd) {
        verseEnd = range.verseEnd != null ? range.verseEnd : null;
      } else if (range.verseEnd != null && range.verseEnd !== range.verseStart) {
        verseEnd = range.verseEnd;
      }
    }
    const isCrossChapter = hasVerse && ranges.some((range) => range.chapterStart !== range.chapterEnd);
    const isList = ranges.length > 1;
    const isVerseRange = hasVerse && (
      isCrossChapter
      || ranges.some((range) => range.chapterStart === range.chapterEnd
        && range.verseEnd != null && range.verseStart != null
        && range.verseEnd !== range.verseStart)
      || ranges.some((range) => range.chapterStart !== range.chapterEnd)
    );
    const isChapterRange = !hasVerse && (chapterEnd > chapterStart || isList);
    const isRange = isList
      || ranges.some(hasRangeEnd);
    const displayRef = formatDisplayRef(book, ranges);
    const verseNumbers = isList && ranges.every((r) => r.chapterStart === r.chapterEnd && r.verseStart != null && r.verseStart === r.verseEnd)
      ? ranges.map((r) => r.verseStart)
      : undefined;
    return {
      raw,
      book,
      canonicalBook: book,
      bookInput,
      chapter: chapterStart,
      chapterStart,
      chapterEnd,
      verseStart,
      verseEnd,
      versePrefix: verseStart != null ? String(verseStart) : '',
      hasColon: !!hasColon,
      isChapterQuery: !hasVerse,
      isVersePrefixQuery: hasVerse,
      isRange: !!isRange,
      isChapterRange: !!isChapterRange,
      isVerseRange: !!isVerseRange,
      isList: !!isList,
      isCrossChapter: !!isCrossChapter,
      isSpoken: !!spoken,
      spoken: !!spoken,
      markers: !!markers,
      ranges: ranges.map((range) => ({
        chapterStart: range.chapterStart,
        chapterEnd: range.chapterEnd,
        verseStart: range.verseStart == null ? null : range.verseStart,
        verseEnd: range.verseEnd == null ? null : range.verseEnd
      })),
      verseNumbers,
      displayRef,
      outOfRange: !!outOfRange
    };
  }

  function parseNumericRest(rawRest, book, opts) {
    const options = opts || {};
    let rest = foldText(rawRest)
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .trim();
    if (!/\d/.test(rest)) return null;
    const hadMarkers = /\b(chapters?|chap|ch|verses?|vs|v)\b/.test(rest);
    rest = rest.replace(/\b(chapters?|chap|ch|verses?|vs|v)\b\.?/g, ' ');
    rest = rest.replace(/\b(to|through|thru|until|unto)\b/g, '-');
    rest = rest.replace(/\s*([:\-,])\s*/g, '$1').replace(/\s+/g, ' ').trim();
    if (!rest || !/^[\d\s:,\-]+$/.test(rest)) return null;
    const rawPieces = rest.split(',');
    if (!rawPieces.length || rawPieces.some((piece) => !piece)) return null;

    const ranges = [];
    let context = null;
    let sawColon = /:/.test(rest);
    let outOfRange = false;
    /* A range past the end of the canon is refused, and the refusal is named.
       A caller that can check the loaded translation instead (the panel does)
       asks for the range anyway and decides for itself. */
    const accept = (range) => {
      if (validateRange(book, range)) return true;
      const problem = rangeProblem(book, range);
      if (!problem) return false;
      if (options.problems) options.problems.push(problem);
      if (!options.allowOutOfRange) return false;
      outOfRange = true;
      return true;
    };

    for (let index = 0; index < rawPieces.length; index += 1) {
      let piece = rawPieces[index].trim();
      if (!piece) return null;
      if (/\s/.test(piece)) {
        piece = piece
          .replace(/^(\d+)\s+(\d)/, '$1:$2')
          .replace(/-(\d+)\s+(\d)/, '-$1:$2');
        if (/\s/.test(piece)) return null;
      }
      let m;
      if ((m = piece.match(/^(\d+):(\d+)-(\d+):(\d+)$/))) {
        const range = {
          chapterStart: Number(m[1]),
          chapterEnd: Number(m[3]),
          verseStart: Number(m[2]),
          verseEnd: Number(m[4])
        };
        if (!accept(range)) return null;
        ranges.push(range);
        context = { kind: 'verse', chapter: range.chapterEnd };
        continue;
      }
      if ((m = piece.match(/^(\d+):(\d+)-(\d+)$/))) {
        const range = {
          chapterStart: Number(m[1]),
          chapterEnd: Number(m[1]),
          verseStart: Number(m[2]),
          verseEnd: Number(m[3])
        };
        if (!accept(range)) return null;
        ranges.push(range);
        context = { kind: 'verse', chapter: range.chapterStart };
        continue;
      }
      if ((m = piece.match(/^(\d+):(\d*)$/))) {
        const chapter = Number(m[1]);
        if (m[2] === '') {
          const range = { chapterStart: chapter, chapterEnd: chapter, verseStart: null, verseEnd: null };
          if (!accept(range)) return null;
          ranges.push(range);
          context = { kind: 'chapter', chapter };
          continue;
        }
        const verse = Number(m[2]);
        const range = { chapterStart: chapter, chapterEnd: chapter, verseStart: verse, verseEnd: verse };
        if (!accept(range)) return null;
        ranges.push(range);
        context = { kind: 'verse', chapter };
        continue;
      }
      if ((m = piece.match(/^(\d+)-(\d+)$/))) {
        const first = Number(m[1]);
        const second = Number(m[2]);
        if (context && context.kind === 'verse') {
          const range = {
            chapterStart: context.chapter,
            chapterEnd: context.chapter,
            verseStart: first,
            verseEnd: second
          };
          if (!accept(range)) return null;
          ranges.push(range);
          continue;
        }
        const range = { chapterStart: first, chapterEnd: second, verseStart: null, verseEnd: null };
        if (!accept(range)) return null;
        ranges.push(range);
        context = { kind: 'chapter', chapter: second };
        continue;
      }
      if ((m = piece.match(/^(\d+)$/))) {
        const value = Number(m[1]);
        if (context && context.kind === 'verse') {
          const range = {
            chapterStart: context.chapter,
            chapterEnd: context.chapter,
            verseStart: value,
            verseEnd: value
          };
          if (!accept(range)) return null;
          ranges.push(range);
          continue;
        }
        const range = { chapterStart: value, chapterEnd: value, verseStart: null, verseEnd: null };
        if (!accept(range)) return null;
        ranges.push(range);
        context = { kind: 'chapter', chapter: value };
        continue;
      }
      return null;
    }
    if (!ranges.length) return null;
    return { ranges, hasColon: sawColon, spoken: false, markers: hadMarkers, outOfRange };
  }

  function parseSpokenRest(rawRest, book, opts) {
    const options = opts || {};
    const cleaned = foldText(rawRest)
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/[,.;!?]+/g, ' ');
    const rawTokens = cleaned.split(/\s+/).map((token) => normalizeSpeechToken(token)).filter(Boolean);
    if (!rawTokens.length) return null;
    const tokens = [];
    let sawMarkers = false;
    for (const token of rawTokens) {
      if (CHAPTER_MARKERS.has(token) || VERSE_MARKERS.has(token)) { sawMarkers = true; continue; }
      if (FILLERS.has(token)) continue;
      if (/[^a-z0-9-]/.test(token)) return null;
      tokens.push(token);
    }
    if (!tokens.length) return null;
    const groups = spokenNumbers(tokens);
    if (!groups || !groups.length) return null;

    let chapter = null;
    let verseStart = null;
    let verseEnd = null;
    let outOfRange = false;
    const chapterInsideCanon = () => {
      if (isValidChapter(book, chapter)) return true;
      const max = BOOK_CHAPTERS[book];
      if (!max || !Number.isInteger(chapter) || chapter < 1 || chapter <= max) return false;
      if (options.problems) options.problems.push(`${book} has ${max} chapters`);
      if (!options.allowOutOfRange) return false;
      outOfRange = true;
      return true;
    };
    if (groups.length === 1) {
      chapter = groups[0].value;
      if (!chapterInsideCanon()) return null;
    } else if (groups.length === 2) {
      chapter = groups[0].value;
      verseStart = groups[1].value;
      if (!chapterInsideCanon() || !Number.isInteger(verseStart) || verseStart < 1) return null;
    } else if (groups.length === 3 && groups[1].connector) {
      chapter = groups[0].value;
      verseStart = groups[1].value;
      verseEnd = groups[2].value;
      if (!chapterInsideCanon() || verseStart < 1 || verseEnd < verseStart) return null;
    } else {
      return null;
    }

    let range;
    if (verseStart == null) {
      range = { chapterStart: chapter, chapterEnd: chapter, verseStart: null, verseEnd: null };
    } else {
      range = {
        chapterStart: chapter,
        chapterEnd: chapter,
        verseStart,
        verseEnd: verseEnd == null ? verseStart : verseEnd
      };
    }
    if (!validateRange(book, range)) {
      const problem = rangeProblem(book, range);
      if (!problem) return null;
      if (options.problems) options.problems.push(problem);
      if (!options.allowOutOfRange) return null;
      outOfRange = true;
    }
    return {
      ranges: [range],
      hasColon: false,
      spoken: true,
      markers: sawMarkers,
      outOfRange
    };
  }

  function parseRestForBook(book, rawRest, raw, bookInput, opts) {
    const rest = String(rawRest || '').trim();
    if (!rest) return null;
    const hadColon = rest.includes(':');
    if (/\d/.test(rest)) {
      const numeric = parseNumericRest(rest, book, opts);
      if (!numeric) return null;
      return buildParsedResult({
        raw,
        book,
        bookInput,
        ranges: numeric.ranges,
        hasColon: hadColon || numeric.hasColon,
        spoken: false,
        markers: numeric.markers,
        outOfRange: numeric.outOfRange
      });
    }
    const spoken = parseSpokenRest(rest, book, opts);
    if (spoken) {
      return buildParsedResult({
        raw,
        book,
        bookInput,
        ranges: spoken.ranges,
        hasColon: hadColon,
        spoken: true,
        markers: spoken.markers,
        outOfRange: spoken.outOfRange
      });
    }
    return null;
  }

  function parseReference(raw, opts) {
    const options = opts || {};
    if (typeof raw !== 'string') return null;
    if (!raw.trim()) return null;
    const prepared = prepareInput(raw);
    if (!prepared) return null;
    const spaced = prepared.replace(/([a-z])(?=\d)/g, '$1 ').replace(/\s+/g, ' ').trim();
    const tokens = spaced.split(' ').filter(Boolean);
    if (tokens.length < 2) return null;

    const maxBookWords = Math.min(tokens.length - 1, 6);
    for (let count = maxBookWords; count >= 1; count -= 1) {
      const lastToken = tokens[count - 1] || '';
      if (count > 1 && /^\d+$/.test(lastToken) && normalizeBookName(tokens.slice(0, count - 1).join(' '))) {
        continue;
      }
      const candidate = tokens.slice(0, count).join(' ');
      const cleanCandidate = candidate.replace(/[.\u2019']+$/g, '').replace(/^[.\u2019']+/g, '');
      const book = normalizeBookName(cleanCandidate);
      if (!book) continue;
      const rest = tokens.slice(count).join(' ');
      if (!rest) continue;
      const parsed = parseRestForBook(book, rest, raw, normalizeBookInput(cleanCandidate), options);
      if (parsed) return parsed;
    }
    return null;
  }

  /* The reference a caller asked for even though it runs past the end of the
     canon, so a caller that can look at the loaded translation can decide for
     itself. Null when the input is not a reference at all. */
  function parseReferenceLoose(raw) {
    return parseReference(raw, { allowOutOfRange: true });
  }

  /* Why a reference was refused, in the operator's words, or null when nothing
     shaped like a reference was refused. 'John 3:999' answers 'John 3:999 —
     John 3 has 36 verses'; 'Zebra 3:1' answers nothing, because no book was
     named. */
  function referenceRefusal(raw) {
    const problems = [];
    if (parseReference(raw, { problems })) return null;
    if (!problems.length) return null;
    const loose = parseReferenceLoose(raw);
    const named = (loose && loose.displayRef) ? `${loose.displayRef} — ` : '';
    return `${named}${problems[0]}`;
  }

  // ---------------------------------------------------------------------------
  // Passage projection
  // ---------------------------------------------------------------------------

  /* One page for a whole passage: every verse a range covers, in order, under
     the reference the box showed for them. The panel projects this as a single
     scene, which is what Studio does with a range. */
  function buildPassageSnapshot(verses, label) {
    const list = (Array.isArray(verses) ? verses : [])
      .filter((verse) => verse && verse.verse != null && String(verse.verse).trim() !== '')
      .map((verse) => ({
        book: String(verse.book == null ? '' : verse.book),
        chapter: String(verse.chapter == null ? '' : verse.chapter),
        verse: String(verse.verse).trim(),
        text: String(verse.text == null ? '' : verse.text)
      }))
      .sort((a, b) => (Number(a.chapter) - Number(b.chapter)) || (Number(a.verse) - Number(b.verse)));
    if (!list.length) return null;
    const first = list[0];
    const last = list[list.length - 1];
    const referenceLabel = String(label == null ? '' : label).trim()
      || `${first.book} ${first.chapter}:${first.verse}`;
    return {
      raw: list.map((verse) => `${verse.verse} ${verse.text}`).join('\n'),
      verseCount: list.length,
      startVerse: first.verse,
      endVerse: last.verse,
      referenceLabel
    };
  }

  // ---------------------------------------------------------------------------
  // Reference extraction from free text
  // ---------------------------------------------------------------------------

  const HOMONYM_BOOKS = new Set(['Mark', 'Job', 'Acts', 'Numbers', 'Revelation', 'Ruth', 'James', 'Judges']);

  function tokenizeWithOffsets(text) {
    const tokens = [];
    const re = /[\p{L}\p{N}]+/gu;
    let match;
    while ((match = re.exec(text)) !== null) {
      tokens.push({ text: match[0], start: match.index, end: match.index + match[0].length });
    }
    return tokens;
  }

  function extractReferences(text) {
    const source = String(text == null ? '' : text);
    if (!source.trim()) return [];
    const tokens = tokenizeWithOffsets(source);
    if (!tokens.length) return [];
    const results = [];
    const seen = new Set();
    let i = 0;

    while (i < tokens.length) {
      let matched = null;
      const maxBookWords = Math.min(6, tokens.length - i - 1);
      for (let count = maxBookWords; count >= 1 && !matched; count -= 1) {
        let contiguous = true;
        for (let j = i + 1; j < i + count; j += 1) {
          const between = source.slice(tokens[j - 1].end, tokens[j].start);
          if (!/^[\s.'\u2019-]*$/.test(between)) { contiguous = false; break; }
        }
        if (!contiguous) continue;
        const lastTokenText = tokens[i + count - 1].text;
        if (count > 1 && /^\d+$/.test(lastTokenText)
          && normalizeBookName(tokens.slice(i, i + count - 1).map((token) => token.text).join(' '))) {
          continue;
        }
        const candidate = tokens.slice(i, i + count).map((token) => token.text).join(' ');
        const cleanCandidate = candidate.replace(/[.\u2019']+$/g, '').replace(/^[.\u2019']+/g, '');
        const book = normalizeBookName(cleanCandidate);
        if (!book) continue;
        const restStartTokenIndex = i + count;
        if (restStartTokenIndex >= tokens.length) continue;
        const bookStart = tokens[i].start;
        const bookEnd = tokens[i + count - 1].end;
        const separator = source.slice(bookEnd, tokens[restStartTokenIndex].start);
        if (!/^\s*$/.test(separator)) continue;

        let best = null;
        const maxRestTokens = Math.min(12, tokens.length - restStartTokenIndex);
        for (let restCount = maxRestTokens; restCount >= 1; restCount -= 1) {
          const firstToken = tokens[restStartTokenIndex];
          const lastToken = tokens[restStartTokenIndex + restCount - 1];
          const restText = source.slice(firstToken.start, lastToken.end);
          const rawSlice = source.slice(bookStart, lastToken.end);
          const parsed = parseRestForBook(book, restText, rawSlice, normalizeBookInput(cleanCandidate));
          if (!parsed) continue;
          best = { parsed, restCount, end: lastToken.end };
          break;
        }
        if (!best) continue;
        matched = {
          book,
          tokenCount: count,
          bookStart,
          bookEnd,
          restStartTokenIndex,
          best
        };
      }
      if (!matched) {
        i += 1;
        continue;
      }

      if (HOMONYM_BOOKS.has(matched.book) && !matched.best.parsed.isVersePrefixQuery) {
        const preceding = source.slice(Math.max(0, matched.bookStart - 30), matched.bookStart).toLowerCase();
        const hasBibleMarker = /\b(book|chapter|read|reading|scripture|verse|bible|in|from|unto)\b/.test(preceding);
        if (!hasBibleMarker) {
          i += 1;
          continue;
        }
      }

      const parsed = matched.best.parsed;
      const key = `${parsed.book}|${parsed.chapterStart}|${parsed.chapterEnd}|${buildRangeKey(parsed.ranges)}`;
      if (seen.has(key)) {
        i = matched.restStartTokenIndex + matched.best.restCount;
        continue;
      }
      seen.add(key);
      const verseGiven = parsed.verseStart != null;
      results.push({
        book: parsed.book,
        chapter: parsed.chapterStart,
        chapterStart: parsed.chapterStart,
        chapterEnd: parsed.chapterEnd,
        verseStart: verseGiven ? parsed.verseStart : 1,
        verseEnd: parsed.verseEnd != null ? parsed.verseEnd : (verseGiven ? parsed.verseStart : null),
        displayRef: parsed.displayRef,
        verseGiven,
        matchStart: matched.bookStart,
        matchEnd: matched.best.end,
        raw: source.slice(matched.bookStart, matched.best.end),
        confidence: parsed.spoken ? (verseGiven ? 0.98 : 0.90) : (verseGiven ? 0.95 : 0.85),
        isRange: parsed.isRange,
        isChapterRange: parsed.isChapterRange,
        isVerseRange: parsed.isVerseRange,
        isList: parsed.isList,
        isCrossChapter: parsed.isCrossChapter,
        isSpoken: parsed.isSpoken,
        ranges: parsed.ranges
      });
      i = matched.restStartTokenIndex + matched.best.restCount;
    }
    return results;
  }

  // ---------------------------------------------------------------------------
  // Contextual hints (ported from Studio's extractContextualHints)
  // ---------------------------------------------------------------------------

  const CONTEXTUAL_PATTERNS = [
    /(?:in|from|read|reading)\s+(?:the\s+)?(?:book\s+(?:of\s+)?)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g,
    /(?:as|just\s+as)\s+(?:it\s+is\s+)?written\s+(?:in\s+)?(?:the\s+)?(?:book\s+(?:of\s+)?)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g,
    /(?:says|wrote|writes)\s+(?:in\s+)?(?:the\s+)?(?:book\s+(?:of\s+)?)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g,
    /(?:the\s+)?(?:apostle|prophet|author)\s+(?:paul|peter|john|james|jude|luke|matthew|mark|isaiah|jeremiah|moses|david|solomon)\s+(?:says|wrote|writes)\s+(?:in\s+)?/gi
  ];

  function extractContextualHints(text, resolveBook) {
    const source = String(text == null ? '' : text);
    const hints = [];
    CONTEXTUAL_PATTERNS.forEach((pattern) => {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(source)) !== null) {
        const bookName = match[1];
        if (!bookName) continue;
        const book = (typeof resolveBook === 'function' ? resolveBook(bookName) : null) || normalizeBookName(bookName);
        if (book) {
          hints.push({
            book,
            hintText: match[0].trim(),
            matchStart: match.index,
            matchEnd: match.index + match[0].length
          });
        }
      }
    });
    return hints;
  }

  // ---------------------------------------------------------------------------
  // Verbatim quote matching (ported from Studio's findVerbatimQuotes)
  // ---------------------------------------------------------------------------

  const verbatimCorpusCache = new WeakMap();

  function addVerbatimVerse(verses, book, chapter, verse, original) {
    if (!original) return;
    const cleaned = String(original).replace(/[^\w\s']/g, '').toLowerCase();
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length < 4) return;
    verses.push({
      book,
      chapter: parseInt(chapter, 10),
      verse: parseInt(verse, 10),
      text: cleaned,
      original: String(original),
      words,
      wordSet: new Set(words)
    });
  }

  function buildVerbatimCorpus(source) {
    const verses = [];
    if (Array.isArray(source)) {
      source.forEach((item) => {
        if (!item) return;
        const title = String(item.title || '');
        const titleParts = title.split(' ');
        const chapter = item.chapter != null && String(item.chapter) !== ''
          ? String(item.chapter)
          : (titleParts.length > 1 ? titleParts[titleParts.length - 1] : '');
        const book = item.book || (titleParts.length > 1 ? titleParts.slice(0, -1).join(' ') : '');
        if (!book || !chapter) return;
        String(item.content || '').split('\n').forEach((line) => {
          const match = String(line || '').match(/^(\d+)\s+(.+)$/);
          if (match) addVerbatimVerse(verses, book, chapter, match[1], match[2]);
        });
      });
      return verses;
    }
    if (source && typeof source === 'object') {
      Object.keys(source).forEach((book) => {
        const chapters = source[book];
        if (!chapters || typeof chapters !== 'object') return;
        Object.keys(chapters).forEach((chapter) => {
          const verseMap = chapters[chapter];
          if (!verseMap || typeof verseMap !== 'object') return;
          Object.keys(verseMap).forEach((verse) => {
            addVerbatimVerse(verses, book, chapter, verse, verseMap[verse]);
          });
        });
      });
    }
    return verses;
  }

  function resolveVerbatimSource(bibleData, versionId) {
    if (bibleData && typeof bibleData === 'object' && !Array.isArray(bibleData) && versionId) {
      const candidate = bibleData[versionId];
      if (Array.isArray(candidate) || (candidate && typeof candidate === 'object' && !candidate.text)) {
        const looksLikeChapterMap = Array.isArray(candidate)
          || Object.values(candidate).some((value) => value && typeof value === 'object');
        if (looksLikeChapterMap) return candidate;
      }
    }
    return bibleData;
  }

  function getVerbatimCorpus(bibleData, versionId) {
    const source = resolveVerbatimSource(bibleData, versionId);
    if (!source) return [];
    if (typeof source !== 'object') return buildVerbatimCorpus(source);
    const cached = verbatimCorpusCache.get(source);
    if (cached) return cached;
    const corpus = buildVerbatimCorpus(source);
    verbatimCorpusCache.set(source, corpus);
    return corpus;
  }

  function maxContiguousWordMatch(queryWords, verseWords) {
    if (!queryWords.length || !verseWords.length) return { maxMatch: 0, matchRatio: 0 };
    const qClean = queryWords.map((word) => String(word).toLowerCase());
    const vClean = verseWords.map((word) => String(word).toLowerCase());
    let maxMatch = 0;
    for (let i = 0; i < qClean.length; i += 1) {
      for (let j = 0; j < vClean.length; j += 1) {
        let len = 0;
        while (i + len < qClean.length && j + len < vClean.length && qClean[i + len] === vClean[j + len]) {
          len += 1;
        }
        if (len > maxMatch) maxMatch = len;
      }
    }
    const matchRatio = maxMatch / Math.max(1, vClean.length);
    return { maxMatch, matchRatio };
  }

  function findVerbatimQuotes(text, bibleData, versionId, candidates) {
    const results = [];
    if (typeof text !== 'string' || !text) return results;
    /* The corpus is lowercased when it is built, so the query has to be too.
       It was not, and a capitalised first word broke the contiguous run at
       word one: "Fear thou not for I am with thee" scored a 3-word run and
       missed Isaiah 41:10, while the same words in lower case found it. */
    const words = text.replace(/[^\w\s']/g, '').toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length < 3) return results;

    const corpus = Array.isArray(candidates) ? candidates : getVerbatimCorpus(bibleData, versionId);
    if (!Array.isArray(corpus) || !corpus.length) return results;

    for (const verse of corpus) {
      if (!verse) continue;
      const vWords = verse.words || String(verse.text || verse.original || '')
        .replace(/[^\w\s']/g, '').toLowerCase().split(/\s+/).filter(Boolean);
      if (vWords.length < 4) continue;
      const { maxMatch, matchRatio } = maxContiguousWordMatch(words, vWords);
      if (maxMatch >= 4 || (maxMatch >= 3 && matchRatio >= 0.60)) {
        const confidence = Math.min(0.98, 0.70 + (maxMatch >= 6 ? 0.20 : maxMatch * 0.04) + matchRatio * 0.10);
        results.push({
          book: verse.book,
          chapter: parseInt(verse.chapter, 10),
          verse: parseInt(verse.verse, 10),
          text: verse.original || verse.text || '',
          reference: `${verse.book} ${parseInt(verse.chapter, 10)}:${parseInt(verse.verse, 10)}`,
          confidence,
          matchType: 'verbatim',
          wordOverlap: matchRatio,
          matchedWords: maxMatch,
          totalVerseWords: vWords.length
        });
      }
    }

    const best = {};
    results.forEach((result) => {
      const key = `${result.book}|${result.chapter}|${result.verse}`;
      if (!best[key] || result.confidence > best[key].confidence) best[key] = result;
    });
    return Object.values(best).sort((a, b) => b.confidence - a.confidence).slice(0, 10);
  }

  const api = {
    ALL_BOOKS,
    BOOK_CHAPTERS,
    normalizeBookName,
    parseReference,
    parseReferenceLoose,
    referenceRefusal,
    chapterVerseCount,
    buildPassageSnapshot,
    extractReferences,
    extractContextualHints,
    findVerbatimQuotes,
    maxContiguousWordMatch,
    listBookAliases: () => Array.from(BOOK_LOOKUP.entries()),
    normalizeSpeechToken,
    numberPhraseValue,
    spokenNumbers,
    NUMBER_WORDS,
    CHAPTER_MARKERS,
    VERSE_MARKERS,
    FILLERS,
    RANGE_CONNECTORS,
    isSpokenNumberWord: (word) => {
      const key = normalizeSpeechToken(word);
      return Object.prototype.hasOwnProperty.call(NUMBER_WORDS, key)
        || Object.prototype.hasOwnProperty.call(NUMBER_ALIASES, key);
    }
  };

  root.BSPBibleRef = api;
  if (typeof window !== 'undefined' && window !== root) window.BSPBibleRef = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
