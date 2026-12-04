"use client";

import { useEffect, useMemo, useRef, useState } from "./react.mjs";
import { CalendarPlus, CircleAlert, FileDown, FileText, ImagePlus, Sparkles, Upload, X } from "./lucide.mjs";
import { categories, describeTime, draftProblem, getOverlapText, itemDay, kinds, localClock, readIcs, readJson, review, timestamp } from "./planner.mjs";
import { readNotes, readScreenshot } from "./reading.mjs";
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "./jsx-runtime.mjs";
function Dialog({
  title,
  onClose,
  children
}) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return _jsx("dialog", {
    ref: ref,
    className: "planner-dialog",
    onCancel: onClose,
    onClick: e => {
      if (e.target === e.currentTarget) onClose();
    },
    "aria-label": title,
    children: _jsxs("div", {
      className: "dialog-content",
      children: [_jsxs("header", {
        className: "dialog-title",
        children: [_jsx("h2", {
          children: title
        }), _jsx("button", {
          className: "icon-button",
          onClick: onClose,
          "aria-label": "\u5173\u95ED",
          children: _jsx(X, {
            size: 20
          })
        })]
      }), children]
    })
  });
}
export function ItemDetails({
  item,
  close,
  edit
}) {
  return _jsxs(Dialog, {
    title: item.title,
    onClose: close,
    children: [_jsxs("dl", {
      className: "item-details",
      children: [_jsxs("div", {
        children: [_jsx("dt", {
          children: "\u65F6\u95F4"
        }), _jsx("dd", {
          children: describeTime(item)
        })]
      }), _jsxs("div", {
        children: [_jsx("dt", {
          children: "\u5F52\u5C5E"
        }), _jsx("dd", {
          children: categories[item.category]
        })]
      }), item.group && _jsxs("div", {
        children: [_jsx("dt", {
          children: "\u8BFE\u7A0B\u6216\u9879\u76EE"
        }), _jsx("dd", {
          children: item.group
        })]
      })]
    }), _jsxs("footer", {
      className: "dialog-actions",
      children: [_jsx("span", {
        className: "spacer"
      }), _jsx("button", {
        className: "button secondary",
        onClick: edit,
        children: "\u7F16\u8F91\u4E8B\u9879"
      }), _jsx("button", {
        className: "button primary",
        onClick: close,
        children: "\u5B8C\u6210"
      })]
    })]
  });
}
const dateTime = (date, time) => date && time ? timestamp(date, time) : undefined;
function Fields({
  draft,
  update
}) {
  const date = itemDay(draft) ?? "";
  const start = draft.type === "deadline" ? localClock(draft.dueAt) : localClock(draft.startAt);
  const end = localClock(draft.endAt);
  const endDate = draft.endAt ? itemDay({
    ...draft,
    startAt: draft.endAt
  }) ?? date : date;
  const set = change => update({
    ...draft,
    ...change
  });
  const setTime = (day, from, to, endDay = day) => {
    const value = dateTime(day, from);
    set({
      date: value ? undefined : day || undefined,
      startAt: draft.type === "deadline" ? undefined : value,
      endAt: draft.type === "deadline" ? undefined : dateTime(endDay, to),
      dueAt: draft.type === "deadline" ? value : undefined,
      needsReview: undefined
    });
  };
  return _jsxs("div", {
    className: "form-fields",
    children: [_jsxs("label", {
      className: "form-wide",
      children: ["\u6807\u9898", _jsx("input", {
        value: draft.title,
        onChange: e => set({
          title: e.target.value
        }),
        maxLength: 160,
        placeholder: "\u4F8B\u5982\uFF1A\u5B9E\u4E60\u9879\u76EE\u4F8B\u4F1A"
      })]
    }), _jsxs("label", {
      children: ["\u5F52\u5C5E", _jsx("select", {
        value: draft.category,
        onChange: e => set({
          category: e.target.value
        }),
        children: Object.entries(categories).map(([id, label]) => _jsx("option", {
          value: id,
          children: label
        }, id))
      })]
    }), _jsxs("label", {
      children: ["\u7C7B\u578B", _jsx("select", {
        value: draft.type,
        onChange: e => {
          const type = e.target.value;
          set({
            type,
            category: type === "study_task" ? "learning" : draft.category,
            date: date || undefined,
            startAt: undefined,
            endAt: undefined,
            dueAt: undefined,
            needsReview: undefined
          });
        },
        children: Object.entries(kinds).map(([id, label]) => _jsx("option", {
          value: id,
          children: label
        }, id))
      })]
    }), _jsxs("label", {
      className: "form-wide",
      children: ["\u8BFE\u7A0B\u6216\u9879\u76EE", _jsx("input", {
        value: draft.group ?? "",
        onChange: e => set({
          group: e.target.value || undefined
        }),
        placeholder: "\u9009\u586B",
        maxLength: 100
      })]
    }), _jsxs("label", {
      children: ["\u65E5\u671F", _jsx("input", {
        type: "date",
        value: date,
        onChange: e => setTime(e.target.value, start, end, endDate === date ? e.target.value : endDate)
      })]
    }), _jsxs("label", {
      children: [draft.type === "deadline" ? "截止时间" : "开始时间", _jsx("input", {
        type: "time",
        value: start,
        disabled: !date,
        onChange: e => setTime(date, e.target.value, end, endDate)
      })]
    }), draft.type !== "deadline" && _jsxs(_Fragment, {
      children: [_jsxs("label", {
        children: ["\u7ED3\u675F\u65F6\u95F4", _jsx("input", {
          type: "time",
          value: end,
          disabled: !date,
          onChange: e => setTime(date, start, e.target.value, endDate)
        })]
      }), _jsxs("label", {
        children: ["\u7ED3\u675F\u65E5\u671F", _jsx("input", {
          type: "date",
          value: endDate,
          disabled: !date || !end,
          onChange: e => setTime(date, start, end, e.target.value || date)
        })]
      })]
    }), draft.type === "study_task" && _jsxs("label", {
      children: ["\u9884\u8BA1\u7528\u65F6\uFF08\u5206\u949F\uFF09", _jsx("input", {
        type: "number",
        min: 1,
        max: 1440,
        value: draft.durationMinutes ?? "",
        onChange: e => {
          const duration = e.target.valueAsNumber;
          set({
            durationMinutes: Number.isNaN(duration) ? undefined : duration
          });
        }
      })]
    }), draft.needsReview && _jsxs("div", {
      className: "form-wide warning",
      children: [_jsx(CircleAlert, {
        size: 17
      }), draft.needsReview, _jsx("button", {
        className: "text-button",
        onClick: () => set({
          needsReview: undefined
        }),
        children: "\u786E\u8BA4\u73B0\u6709\u4FE1\u606F"
      })]
    })]
  });
}
export function ItemEditor({
  item,
  initial,
  records,
  save,
  close
}) {
  const [draft, setDraft] = useState(initial);
  const [saving, pending] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [remove, setRemove] = useState(false);
  const check = review(draft, records, item?.id);
  const problem = draftProblem(draft);
  const warning = check.overlaps.length > 0 || check.kind !== "new";
  const update = next => {
    setDraft(next);
    confirm(false);
  };
  async function persist() {
    pending(true);
    const after = item ? records.map(record => record.id === item.id ? {
      ...draft,
      id: item.id,
      done: item.done
    } : record) : [...records, {
      ...draft,
      id: crypto.randomUUID(),
      done: false
    }];
    const ok = await save(after, item ? "安排已更新" : "安排已添加");
    pending(false);
    if (ok) close();
  }
  return _jsxs(Dialog, {
    title: item ? "编辑安排" : initial.type === "study_task" ? "添加学习任务" : "添加安排",
    onClose: close,
    children: [_jsx(Fields, {
      draft: draft,
      update: update
    }), warning && draft.title && _jsxs("div", {
      className: "check-note",
      children: [_jsx(CheckDetails, {
        draft: draft,
        decision: check
      }), _jsxs("label", {
        className: "check-label",
        children: [_jsx("input", {
          type: "checkbox",
          checked: confirmed,
          onChange: e => confirm(e.target.checked)
        }), "\u4ECD\u7136\u4FDD\u5B58\u6B64\u5B89\u6392"]
      })]
    }), _jsxs("footer", {
      className: "dialog-actions",
      children: [item && _jsx("button", {
        className: "text-button danger",
        onClick: () => setRemove(true),
        disabled: saving,
        children: "\u5220\u9664"
      }), _jsx("span", {
        className: "spacer"
      }), _jsx("button", {
        className: "button secondary",
        onClick: close,
        children: "\u53D6\u6D88"
      }), _jsxs("button", {
        className: "button primary",
        onClick: persist,
        disabled: !!problem || warning && !confirmed || saving,
        children: [_jsx(CalendarPlus, {
          size: 17
        }), "\u4FDD\u5B58\u5B89\u6392"]
      })]
    }), remove && item && _jsxs("div", {
      className: "warning delete-confirm",
      children: [_jsxs("span", {
        children: ["\u5220\u9664\u300C", item.title, "\u300D\uFF1F"]
      }), _jsx("button", {
        className: "text-button",
        onClick: () => setRemove(false),
        children: "\u53D6\u6D88"
      }), _jsx("button", {
        className: "text-button danger",
        disabled: saving,
        onClick: async () => {
          pending(true);
          const ok = await save(records.filter(row => row.id !== item.id), "安排已删除");
          if (ok) close();
          pending(false);
        },
        children: "\u786E\u8BA4\u5220\u9664"
      })]
    })]
  });
}
function CheckDetails({
  draft,
  decision
}) {
  return _jsxs("div", {
    className: "check-info",
    children: [decision.item && decision.kind === "duplicate" && _jsxs("p", {
      children: ["\u5DF2\u5B58\u5728\u540C\u4E00\u4E8B\u9879 \xB7 ", describeTime(decision.item)]
    }), decision.item && (decision.kind === "possible" || decision.kind === "changed") && _jsxs("p", {
      children: [decision.kind === "changed" ? "来源事项有更新" : "可能是同一事项", " \xB7 \u539F ", describeTime(decision.item), "\uFF0C\u65B0 ", describeTime(draft)]
    }), decision.overlaps.map(other => _jsxs("p", {
      children: ["\u4E0E\u300C", other.title, "\u300D\u649E\u671F \xB7 ", getOverlapText(draft, other)]
    }, other.id))]
  });
}
const makeRows = drafts => drafts.map(draft => ({
  draft,
  id: crypto.randomUUID()
}));
const example = '{\n  "version": 1,\n  "timezone": "Asia/Shanghai",\n  "items": [{"type": "study_task", "category": "learning", "title": "练习动态规划", "durationMinutes": 45}]\n}';
export function ImportEditor({
  records,
  close,
  save,
  initiallyAi,
  cloud
}) {
  const [mode, setMode] = useState(initiallyAi ? "ai" : "file");
  const [rows, setRows] = useState([]);
  const [issues, setIssues] = useState([]);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState("");
  const [image, setImage] = useState();
  const [progress, setProgress] = useState();
  const [online, setOnline] = useState(false);
  const [openRow, setOpenRow] = useState();
  const files = useRef(null);
  useEffect(() => {
    if (!cloud) return;
    void fetch("/api/extract").then(r => r.ok ? r.json() : null).then(r => setOnline(Boolean(r?.available))).catch(() => {});
  }, [cloud]);
  const batch = useMemo(() => {
    let items = [...records];
    let selected = 0;
    const checks = rows.map(row => {
      const problem = draftProblem(row.draft);
      const decision = review(row.draft, items);
      const choice = row.choice ?? (decision.kind === "new" ? "new" : "skip");
      const valid = !problem && (!decision.overlaps.length || row.keepOverlap);
      if (choice !== "skip" && valid) {
        const target = choice === "update" ? decision.item : undefined;
        if (choice === "new" || target) {
          const item = {
            ...row.draft,
            externalId: choice === "new" && decision.item?.externalId === row.draft.externalId && row.draft.externalId ? undefined : row.draft.externalId ?? target?.externalId,
            id: target?.id ?? row.id,
            done: target?.done ?? false
          };
          items = target ? items.map(other => other.id === target.id ? item : other) : [...items, item];
          selected++;
        }
      }
      return {
        row,
        problem,
        decision,
        choice,
        valid
      };
    });
    return {
      items,
      selected,
      checks
    };
  }, [rows, records]);
  function accept(content, name) {
    setNotice("");
    setIssues([]);
    try {
      const isIcs = name.toLowerCase().endsWith(".ics") || content.trimStart().startsWith("BEGIN:VCALENDAR");
      const parsed = isIcs ? {
        drafts: readIcs(content),
        issues: []
      } : readJson(content);
      setRows(previous => [...previous, ...makeRows(parsed.drafts)]);
      setIssues(parsed.issues);
      setNotice(`读取了 ${parsed.drafts.length} 项${name ? ` · ${name}` : ""}。`);
    } catch (error) {
      setIssues([error instanceof Error ? error.message : "文件读取失败。"]);
    }
  }
  async function importFile(file) {
    if (file.size > 5_000_000) {
      setIssues(["请选择 5 MB 以内的 ICS 或 JSON。"]);
      return;
    }
    try {
      accept(await file.text(), file.name);
    } catch {
      setIssues(["文件读取失败，请重新选择。"]);
    }
  }
  function selectImage(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8_000_000) {
      setIssues(["请选择 8 MB 以内的 PNG、JPEG 或 WebP。"]);
      return;
    }
    setImage(file);
    setIssues([]);
  }
  async function extract() {
    setBusy(true);
    setIssues([]);
    setProgress(undefined);
    setNotice("");
    try {
      if (online) {
        const imageData = image ? await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(image);
        }) : undefined;
        const response = await fetch("/api/extract", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            message,
            image: imageData,
            drafts: rows.filter(row => row.draft.source === "ai" || row.draft.source === "image").map(row => row.draft)
          })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "识别失败，请重试。");
        setRows(previous => [...previous.filter(row => row.draft.source !== "ai" && row.draft.source !== "image"), ...makeRows(result.items)]);
        setNotice(result.reply);
      } else {
        const text = image ? await readScreenshot(image, setProgress) : message;
        const drafts = readNotes(text, image ? "image" : "ai");
        if (image && message.trim()) drafts.push(...readNotes(message, "ai"));
        if (!drafts.length) {
          if (image && text.trim()) setMessage(text.slice(0, 5000));
          throw new Error("没有找到明确的事项。请补写标题和日期，或添加一条手动草稿。");
        }
        setRows(previous => [...previous, ...makeRows(drafts)]);
        setNotice(`${image ? "已在浏览器识别截图" : "已提取文字中的安排"}，请核对 ${drafts.length} 条草稿。`);
      }
      setMessage("");
      setImage(undefined);
    } catch (error) {
      setIssues([error instanceof Error ? error.message : "识别失败，请尝试更清晰的截图或直接输入文字。"]);
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }
  function change(row, patch) {
    setRows(previous => previous.map(other => other.id === row.id ? {
      ...other,
      ...patch
    } : other));
  }
  async function commit() {
    setBusy(true);
    const ok = await save(batch.items, `已保存 ${batch.selected} 项${rows.length > batch.selected ? `，跳过 ${rows.length - batch.selected} 项` : ""}`);
    setBusy(false);
    if (ok) close();
  }
  return _jsxs(Dialog, {
    title: "\u5BFC\u5165\u5B89\u6392",
    onClose: close,
    children: [_jsxs("div", {
      className: "dialog-tabs",
      children: [_jsxs("button", {
        className: mode === "file" ? "selected" : "",
        onClick: () => setMode("file"),
        children: [_jsx(FileText, {
          size: 17
        }), " ICS / JSON"]
      }), _jsxs("button", {
        className: mode === "ai" ? "selected" : "",
        onClick: () => setMode("ai"),
        children: [_jsx(Sparkles, {
          size: 17
        }), " \u622A\u56FE\u4E0E\u804A\u5929"]
      })]
    }), mode === "file" ? _jsxs("div", {
      className: "input-section",
      children: [_jsx("input", {
        ref: files,
        type: "file",
        hidden: true,
        accept: ".ics,.json,text/calendar,application/json",
        onChange: e => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = "";
        }
      }), _jsxs("button", {
        className: "dropzone",
        onClick: () => files.current?.click(),
        onDragOver: e => e.preventDefault(),
        onDrop: e => {
          e.preventDefault();
          const file = e.dataTransfer.files[0];
          if (file) void importFile(file);
        },
        children: [_jsx(Upload, {
          size: 24
        }), _jsx("strong", {
          children: "\u9009\u62E9\u6216\u62D6\u5165\u6587\u4EF6"
        }), _jsx("span", {
          children: "\u652F\u6301 Blackboard \u7684 .ics \u6587\u4EF6\u4E0E JSON"
        })]
      }), _jsxs("details", {
        className: "json-details",
        children: [_jsx("summary", {
          children: "\u7C98\u8D34 JSON"
        }), _jsx("textarea", {
          rows: 4,
          placeholder: example,
          value: json,
          onChange: e => setJson(e.target.value)
        }), _jsxs("div", {
          className: "inline-actions",
          children: [_jsxs("a", {
            className: "button secondary",
            href: `data:application/json;charset=utf-8,${encodeURIComponent(example)}`,
            download: "\u65E5\u7A0B\u5BFC\u5165\u793A\u4F8B.json",
            children: [_jsx(FileDown, {
              size: 17
            }), "\u793A\u4F8B"]
          }), _jsx("button", {
            className: "button secondary",
            disabled: !json.trim(),
            onClick: () => accept(json, ""),
            children: "\u8BFB\u53D6 JSON"
          })]
        })]
      })]
    }) : _jsxs("div", {
      className: "input-section ai-section",
      onDragOver: e => e.preventDefault(),
      onDrop: e => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file) selectImage(file);
      },
      onPaste: e => {
        const file = Array.from(e.clipboardData.files).find(file => file.type.startsWith("image/"));
        if (file) {
          e.preventDefault();
          selectImage(file);
        }
      },
      children: [_jsxs("label", {
        children: ["\u4F60\u60F3\u52A0\u5165\u4EC0\u4E48\uFF1F", _jsx("textarea", {
          rows: 3,
          value: message,
          maxLength: 5000,
          onChange: e => setMessage(e.target.value),
          placeholder: "\u4F8B\u5982\uFF1A\u4E0B\u5468\u60F3\u7EC3\u4E24\u6B21\u7B97\u6CD5\uFF0C\u6BCF\u6B21 45 \u5206\u949F\u3002"
        })]
      }), image && _jsxs("div", {
        className: "image-name",
        children: [_jsx(ImagePlus, {
          size: 17
        }), image.name, _jsx("button", {
          className: "icon-button",
          "aria-label": "\u79FB\u9664\u622A\u56FE",
          onClick: () => setImage(undefined),
          children: _jsx(X, {
            size: 16
          })
        })]
      }), _jsxs("div", {
        className: "inline-actions",
        children: [_jsxs("label", {
          className: "button secondary upload-label",
          children: [_jsx(ImagePlus, {
            size: 17
          }), "\u6DFB\u52A0\u622A\u56FE", _jsx("input", {
            type: "file",
            accept: "image/png,image/jpeg,image/webp",
            onChange: e => {
              const file = e.target.files?.[0];
              if (file) selectImage(file);
              e.target.value = "";
            }
          })]
        }), _jsxs("button", {
          className: "button primary",
          disabled: busy || !image && !message.trim(),
          onClick: extract,
          children: [_jsx(Sparkles, {
            size: 17
          }), busy ? progress === undefined ? "正在识别…" : `正在识别 ${progress}%` : "生成草稿"]
        })]
      }), _jsx("p", {
        className: "small-note",
        children: online ? "图片会发送给 AI 识别。核对后再保存。" : "截图可拖入或粘贴。当前截图在浏览器内识别，草稿可手动修正。"
      })]
    }), notice && _jsx("p", {
      className: "small-note",
      role: "status",
      children: notice
    }), issues.map((issue, i) => _jsxs("p", {
      className: "warning",
      role: "alert",
      children: [_jsx(CircleAlert, {
        size: 17
      }), issue]
    }, i)), rows.length > 0 && _jsxs("section", {
      className: "review-list",
      children: [_jsxs("h3", {
        children: ["\u5BFC\u5165\u9884\u89C8 ", _jsxs("span", {
          children: [rows.length, " \u9879"]
        })]
      }), batch.checks.map(({
        row,
        problem,
        decision,
        choice
      }) => _jsxs("article", {
        className: "review-row",
        children: [_jsxs("div", {
          className: "review-heading",
          children: [_jsxs("div", {
            children: [_jsx("span", {
              className: `badge ${row.draft.category}`,
              children: categories[row.draft.category]
            }), _jsx("strong", {
              children: row.draft.title
            })]
          }), _jsx("button", {
            className: "text-button",
            onClick: () => setOpenRow(openRow === row.id ? undefined : row.id),
            children: openRow === row.id ? "收起" : "编辑"
          })]
        }), _jsxs("p", {
          className: "small-note",
          children: [describeTime(row.draft), row.draft.evidence && ` · 原文 ${row.draft.evidence}`]
        }), problem && _jsx("p", {
          className: "warning",
          children: problem
        }), _jsx(CheckDetails, {
          draft: row.draft,
          decision: decision
        }), openRow === row.id && _jsx(Fields, {
          draft: row.draft,
          update: draft => change(row, {
            draft,
            keepOverlap: false
          })
        }), _jsxs("div", {
          className: "review-actions",
          children: [_jsxs("select", {
            "aria-label": `${row.draft.title}的导入方式`,
            value: choice,
            onChange: e => change(row, {
              choice: e.target.value
            }),
            children: [_jsx("option", {
              value: "skip",
              children: "\u8DF3\u8FC7"
            }), decision.item && decision.kind !== "duplicate" && _jsx("option", {
              value: "update",
              children: "\u66F4\u65B0\u5DF2\u6709\u4E8B\u9879"
            }), decision.kind !== "duplicate" && _jsx("option", {
              value: "new",
              children: "\u65B0\u589E"
            })]
          }), decision.overlaps.length > 0 && choice !== "skip" && _jsxs("label", {
            className: "check-label",
            children: [_jsx("input", {
              type: "checkbox",
              checked: row.keepOverlap ?? false,
              onChange: e => change(row, {
                keepOverlap: e.target.checked
              })
            }), "\u786E\u8BA4\u4FDD\u7559\u91CD\u53E0"]
          })]
        })]
      }, row.id))]
    }), _jsxs("footer", {
      className: "dialog-actions",
      children: [_jsx("span", {
        className: "spacer"
      }), _jsx("button", {
        className: "button secondary",
        onClick: close,
        children: "\u5173\u95ED"
      }), _jsxs("button", {
        className: "button primary",
        disabled: !batch.selected || busy,
        onClick: commit,
        children: ["\u786E\u8BA4\u4FDD\u5B58 ", batch.selected, " \u9879"]
      })]
    })]
  });
}