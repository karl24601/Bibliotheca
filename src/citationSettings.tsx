import { useState, Fragment } from "react";
import { summary } from "./model";
import { lang, unknown } from "./language";
import { RotateCcw, Plus, Trash2 } from "lucide-react";
import { Modal } from "./ui";
import { parseCitation } from "./citations";
import {
  fields,
  citationStyles,
  stylesOf,
  defaultCitationRules,
  checkCitationRules,
  type CitationRules,
  type CitationStyle,
} from "./citationRules";
export function CitationSettings({
  close,
  source,
  apply,
}: {
  close: () => void;
  source: string;
  apply: () => void;
}) {
  const [rules, change] = useState<CitationRules>(() => {
    const saved = window.desktop.citationRules();
    return { ...saved, exclude: saved.exclude.split("\n").join("，") };
  });
  const [key, select] = useState<CitationStyle>(
    rules.style === "自动" ? "中文" : rules.style,
  );
  const [adding, show] = useState(false),
    [newLang, write] = useState("");
  const styles = stylesOf(rules);
  function add() {
    const label = lang(newLang);
    if (
      !newLang.trim() ||
      label === unknown ||
      label === "自动" ||
      Object.hasOwn(Object.prototype, label) ||
      styles.includes(label)
    ) {
      warn("请填写新的语言名称");
      return;
    }
    change({ ...rules, templates: { ...rules.templates, [label]: "" } });
    show(false);
    write("");
    select(label);
    warn("");
  }
  const [error, warn] = useState("");
  const [sample, type] = useState(source);
  let preview = "";
  if (sample.trim())
    try {
      const row = parseCitation(sample, rules);
      preview = summary(row);
    } catch {}
  function save() {
    try {
      checkCitationRules(rules);
      window.desktop.citationRules(rules);
      apply();
      close();
    } catch (e: any) {
      warn(e.message);
    }
  }
  return (
    <Modal wide title="引文识别" close={close}>
      <div className="body stack citationPanel">
        <div className="between">
          <h3>引用规则</h3>
          <div className="row">
            {!citationStyles.includes(key) ? (
              <button
                className="icon"
                title="删除语言"
                onClick={() => {
                  const templates = { ...rules.templates };
                  delete templates[key];
                  change({
                    ...rules,
                    style: rules.style === key ? "自动" : rules.style,
                    templates,
                  });
                  select("中文");
                  warn("");
                }}
              >
                <Trash2 />
              </button>
            ) : (
              <button
                className="icon"
                title="恢复默认引用规则"
                onClick={() =>
                  change({
                    ...rules,
                    templates: {
                      ...rules.templates,
                      [key]: defaultCitationRules.templates[key],
                    },
                  })
                }
              >
                <RotateCcw />
              </button>
            )}
          </div>
        </div>
        <div className="tabs">
          {styles.map((k) => (
            <Fragment key={k}>
              <button
                className={key === k ? "on" : ""}
                onClick={() => select(k)}
              >
                {k}
              </button>
              {k === styles.at(-1) && (
                <button
                  className="addLang"
                  onClick={() => {
                    show(!adding);
                    warn("");
                  }}
                >
                  <Plus />
                  新增语言
                </button>
              )}
            </Fragment>
          ))}
        </div>
        {adding && (
          <div className="newRule">
            <input
              autoFocus
              maxLength={48}
              placeholder="语言名称"
              aria-label="语言名称"
              value={newLang}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) add();
              }}
            />
            <button
              className="btn"
              onClick={() => {
                show(false);
                warn("");
              }}
            >
              取消
            </button>
            <button className="btn primary" onClick={add}>
              添加
            </button>
          </div>
        )}
        <textarea
          spellCheck={false}
          aria-label="引用规则"
          rows={5}
          value={rules.templates[key]}
          onChange={(e) =>
            change({
              ...rules,
              templates: { ...rules.templates, [key]: e.target.value },
            })
          }
        />
        <div className="between">
          <h3>排除规则</h3>
          <button
            className="icon"
            title="恢复默认排除规则"
            onClick={() =>
              change({
                ...rules,
                exclude: defaultCitationRules.exclude.split("\n").join("，"),
                omit: [],
              })
            }
          >
            <RotateCcw />
          </button>
        </div>
        <textarea
          aria-label="排除词"
          rows={2}
          value={rules.exclude}
          onChange={(e) => change({ ...rules, exclude: e.target.value })}
        />
        <div className="row wrap omitFields">
          {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={rules.omit.includes(k)}
                onChange={(e) =>
                  change({
                    ...rules,
                    omit: e.target.checked
                      ? [...rules.omit, k]
                      : rules.omit.filter((v) => v !== k),
                  })
                }
              />
              {fields[k]}
            </label>
          ))}
        </div>
        <input
          aria-label="填写引文"
          value={sample}
          onChange={(e) => type(e.target.value)}
          placeholder="填写引文"
        />
        {preview && <small className="word">{preview}</small>}
      </div>
      <footer>
        {error && (
          <span className="warn" role="alert">
            {error}
          </span>
        )}
        <button className="btn" onClick={close}>
          取消
        </button>
        <button data-save="" className="btn primary" onClick={save}>
          保存
        </button>
      </footer>
    </Modal>
  );
}
