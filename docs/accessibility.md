# Accessibility

## How steps are counted

Count each deliberate activation from the first screen that shows the purpose. Leave out signing in, for both.

| | Step 1 | Step 2 | Total |
| --- | --- | --- | --- |
| Allow one purpose | Turn on the switch | Confirm choices | 2 |
| Withdraw one purpose | Withdraw | Yes, withdraw | 2 |

`e2e/run.ts` counts the withdrawal and fails if it is not 2.

## What is built in

- Every control has a name, a role and a state. State is shown by a word and a shape, not by colour alone.
- Results are spoken: "Withdrawn. Corner Shop must stop within 60 seconds."
- When the confirm button appears, the keyboard and the screen reader move to it.
- Controls are at least 48 points high. Text follows the phone's text size.
- Light and dark appearance follow the phone.

## What was tested

| Test | Tool | Result |
| --- | --- | --- |
| Review, allow and withdraw by keyboard alone | Chrome, automated in `e2e/run.ts` | Pass |
| TalkBack on an Android phone | | **Not tested yet** |
| A keyboard connected to an Android phone | | **Not tested yet** |

The problem statement asks for the screen reader, browser and device used. Fill in this table after testing on a real phone. Do not mark a row as passed without doing it.

| Date | Tester | Phone | Android | App version | Screen reader and version | Review | Allow | Withdraw | Problems found |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |
