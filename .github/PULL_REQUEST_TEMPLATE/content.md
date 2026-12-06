<!-- Content PR: one component (or one part of it). Open with ?template=content.md -->

## Component

`<componentId>`: what this PR adds (outline, lessons, exam, bank, lab, cheat sheet, visuals).

## Review checklist

- [ ] Every claim checked against the component's source or the pinned tool's docs; version
      differences flagged in the lesson.
- [ ] No sentence, figure, table or example taken from a source.
- [ ] Each Learn step covers what / why / how / detect / fix / trade-offs where relevant,
      concisely.
- [ ] Questions: every one a real case (role, situation, detail, decision); every option
      explained; hints present; ladder complete and ordered easy to challenging;
      misconceptions realistic.
- [ ] No guessing cues: options of similar length (checked), no "all/none of the above", no
      absolute-word or keyword-echo cues, options make sense in any order.
- [ ] Bank questions added for this component, distinct from lesson and exam questions.
- [ ] Lab outputs come from a real run (`pnpm lab:run content/<syllabus>/<id>/lab.yaml`; log
      attached below).
- [ ] Visuals readable at 360 px, keyboard and reduced-motion OK.

## Checks

- [ ] `pnpm content:check` passes.
- [ ] Fact-check pass by a reviewer who did not write the content: result and anything that
      could not be verified.
- [ ] Copyright pass: lesson text compared with the source sections used.

## Lab-runner log

<details><summary>.lab-runner/…log</summary>

```
paste the log here
```

</details>
