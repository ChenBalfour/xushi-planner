CREATE TABLE `boards` (
  `owner` text PRIMARY KEY NOT NULL,
  `revision` integer NOT NULL,
  `items` text NOT NULL
);
