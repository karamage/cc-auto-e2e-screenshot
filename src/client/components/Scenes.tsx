import type { ReactNode } from "react";
import type { TestSuite } from "../../shared/types.ts";
import { t } from "../i18n.ts";
import { testTitles } from "../spec.ts";

/** 書いてあるテストが何をするのかを、場面ごとに言葉で出す。コードを読まなくても確かめられるようにする */
export function Scenes({
  suite,
  thumbnail,
}: {
  suite: TestSuite;
  /** 場面の画像。まだ撮っていなければ null */
  thumbnail: (shotId: string) => ReactNode;
}) {
  const { plan, variants, files } = suite;
  const text = t().tests;
  const testCount = files.reduce((n, file) => n + testTitles(file.content ?? "").length, 0);
  const captured = plan.shots.some((shot) => thumbnail(shot.id) !== null);
  return (
    <>
      <p className="muted">
        {text.summary(plan.shots.length, plan.shots.length * variants.length, testCount)}
        {variants.length > 1 && ` (${variants.map((v) => v.label).join(", ")})`}
      </p>
      <ol className="scenes" data-thumbnails={captured || undefined}>
        {plan.shots.map((shot, i) => (
          <li key={shot.id}>
            <div className="scene-thumb">{thumbnail(shot.id) ?? <span>{i + 1}</span>}</div>
            <div className="scene-body">
              <header>
                <h3>{shot.title}</h3>
                <code>{shot.path}</code>
              </header>
              <div className="scene-columns">
                <section>
                  <h4>{text.steps}</h4>
                  {shot.steps.length === 0 ? (
                    <p>{text.noSteps}</p>
                  ) : (
                    <ol className="scene-steps">
                      {shot.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  )}
                </section>
                {shot.checks.length > 0 && (
                  <section>
                    <h4>{text.checks}</h4>
                    <ul className="scene-checks">
                      {shot.checks.map((check) => (
                        <li key={check}>{check}</li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
              {shot.data !== "" && (
                <p className="scene-data">
                  <span>{text.data}</span> {shot.data}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      {plan.notes !== "" && (
        <section className="prose">
          <h3>{t().run.notes}</h3>
          <p>{plan.notes}</p>
        </section>
      )}
    </>
  );
}
