import type { TestFile, TestSuite } from "../../shared/types.ts";
import { t } from "../i18n.ts";
import { testTitles } from "../spec.ts";

/** 書いてあるテストが何をするのか。場面ごとの説明を先に出し、コードは開いたときだけ見せる */
export function TestSuiteView({ suite }: { suite: TestSuite }) {
  const { plan, variants, files } = suite;
  const text = t().tests;
  const testCount = files.reduce((n, file) => n + testTitles(file.content ?? "").length, 0);
  return (
    <div className="suite">
      <p>
        <strong>
          {text.summary(plan.shots.length, plan.shots.length * variants.length, testCount)}
        </strong>
        {variants.length > 1 && ` (${variants.map((v) => v.label).join(", ")})`}
      </p>
      <ol className="scenes">
        {plan.shots.map((shot, i) => (
          <li key={shot.id}>
            <header>
              <span className="scene-number">{i + 1}</span>
              <h3>{shot.title}</h3>
              <code>{shot.path}</code>
            </header>
            <dl>
              <dt>{text.steps}</dt>
              <dd>
                {shot.steps.length === 0 ? (
                  text.noSteps
                ) : (
                  <ol>
                    {shot.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                )}
              </dd>
              {shot.checks.length > 0 && (
                <>
                  <dt>{text.checks}</dt>
                  <dd>
                    <ul>
                      {shot.checks.map((check) => (
                        <li key={check}>{check}</li>
                      ))}
                    </ul>
                  </dd>
                </>
              )}
              {shot.data !== "" && (
                <>
                  <dt>{text.data}</dt>
                  <dd>{shot.data}</dd>
                </>
              )}
            </dl>
          </li>
        ))}
      </ol>
      {plan.notes !== "" && (
        <details>
          <summary>{t().run.notes}</summary>
          <p className="prose">{plan.notes}</p>
        </details>
      )}
      <details>
        <summary>{text.code}</summary>
        {files.map((file) => (
          <FileView key={file.path} file={file} />
        ))}
      </details>
    </div>
  );
}

function FileView({ file }: { file: TestFile }) {
  const titles = testTitles(file.content ?? "");
  return (
    <details className="test-file">
      <summary>
        <span className="mono">{file.path}</span>{" "}
        {titles.length > 0 && <span className="muted">{t().tests.testCount(titles.length)}</span>}
      </summary>
      {titles.length > 0 && (
        <ul className="test-titles">
          {titles.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
      )}
      <pre>{file.content ?? t().run.tooLarge}</pre>
    </details>
  );
}
