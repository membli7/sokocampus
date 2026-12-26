"use client";
import { useState } from "react";
import { Button } from "@soko/ui";
import { gradeNeeded } from "./tools";
export function Study({ cards, save }) {
  const [show, reveal] = useState(false),
    [grade, result] = useState("");
  const card = cards[0];
  function move(known) {
    if (save(known ? cards.slice(1) : [...cards.slice(1), card])) reveal(false);
  }
  return (
    <>
      <section>
        <h2>Study cards</h2>
        {card ? (
          <article>
            <small>{cards.length} in your revision queue</small>
            <h3>{card.question}</h3>
            {show ? (
              <>
                <p>{card.answer}</p>
                <div className="hubRow">
                  <Button onClick={() => move(false)}>Practise again</Button>
                  <button type="button" onClick={() => move(true)}>
                    Mastered · remove
                  </button>
                </div>
              </>
            ) : (
              <Button onClick={() => reveal(true)}>Reveal answer</Button>
            )}
          </article>
        ) : (
          <p>Test yourself before you look at the answer. Hard cards go back into the queue.</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const question = form.elements.question.value.trim(),
              answer = form.elements.answer.value.trim();
            if (question && answer && save([...cards, { question, answer }])) form.reset();
          }}
        >
          <label>
            Question
            <input name="question" required maxLength={180} pattern=".*\S.*" />
          </label>
          <label>
            Answer
            <input name="answer" required maxLength={400} pattern=".*\S.*" />
          </label>
          <Button>Add card</Button>
        </form>
      </section>
      <section>
        <h2>Exam target</h2>
        <p>Work out the average you need on remaining assessments.</p>
        <form
          onChange={() => result("")}
          onSubmit={(e) => {
            e.preventDefault();
            const [a, b, c] = Array.from(new FormData(e.currentTarget).values(), Number);
            const n = gradeNeeded(a, b, c);
            result(
              n > 100
                ? "That target is out of reach with these weights."
                : n === 0
                  ? "You’ve reached this target."
                  : "Aim for at least " + n + "% on the remaining work.",
            );
          }}
        >
          {["Current average (%)", "Completed weight (%)", "Target grade (%)"].map((x, i) => (
            <label key={x}>
              {x}
              <input type="number" min="0" max={i === 1 ? 99 : 100} required name={"score" + i} />
            </label>
          ))}
          <Button>Calculate</Button>
          <output>{grade}</output>
        </form>
      </section>
    </>
  );
}
