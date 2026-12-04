"use client";

import { useEffect, useRef, useState } from "./react.mjs";
import { BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, CircleCheck, Inbox, Plus, Upload, X } from "./lucide.mjs";
import { categories, dayShift, describeTime, itemDay, itemSchema, localClock, localDate, timestamp, weekOf } from "./planner.mjs";
import { ImportEditor, ItemDetails, ItemEditor } from "./planner-editor.mjs";
import { jsx as _jsx, jsxs as _jsxs } from "./jsx-runtime.mjs";
const localKey = "purple-study-board-v1";
const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const filters = ["school", "internship", "learning"];
const dateName = date => Number(date.slice(5, 7)) + "月" + Number(date.slice(8)) + "日";
const weekName = start => dateName(start) + " – " + dateName(dayShift(start, 6));
const monthStart = date => date.slice(0, 7) + "-01";
const monthName = date => date.slice(0, 4) + " 年 " + Number(date.slice(5, 7)) + " 月";
function moveMonth(date, offset) {
  const month = new Date(monthStart(date) + "T12:00:00Z");
  month.setUTCMonth(month.getUTCMonth() + offset);
  const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  return dayShift(month.toISOString().slice(0, 10), Math.min(Number(date.slice(8)), last) - 1);
}
function CalendarSketch() {
  const canvas = useRef(null);
  useEffect(() => {
    const art = canvas.current?.getContext("2d");
    if (!art) return;
    art.setTransform(2, 0, 0, 2, 0, 0);
    art.clearRect(0, 0, 320, 128);
    art.lineCap = "round";
    art.lineJoin = "round";
    function stroke(color, width, shape) {
      if (!art) return;
      art.beginPath();
      art.strokeStyle = color;
      art.lineWidth = width;
      shape(art);
      art.stroke();
    }
    stroke("#a47637", 1.05, pen => {
      pen.moveTo(15, 108);
      pen.bezierCurveTo(45, 94, 84, 87, 91, 103);
      pen.bezierCurveTo(103, 130, 200, 125, 256, 94);
      pen.bezierCurveTo(300, 71, 315, 55, 293, 53);
      pen.bezierCurveTo(270, 52, 248, 61, 235, 72);
    });
    stroke("#573c68", 1.55, pen => {
      pen.moveTo(102, 54);
      pen.bezierCurveTo(119, 46, 150, 42, 166, 54);
      pen.bezierCurveTo(185, 34, 213, 29, 238, 35);
      pen.lineTo(235, 90);
      pen.bezierCurveTo(205, 88, 182, 95, 167, 107);
      pen.bezierCurveTo(147, 98, 123, 98, 102, 104);
      pen.bezierCurveTo(100, 85, 102, 72, 102, 54);
      pen.moveTo(166, 54);
      pen.bezierCurveTo(165, 70, 165, 94, 167, 107);
      pen.moveTo(103, 57);
      pen.lineTo(95, 61);
      pen.lineTo(96, 110);
      pen.bezierCurveTo(121, 107, 144, 105, 167, 114);
      pen.bezierCurveTo(192, 101, 217, 96, 242, 98);
      pen.lineTo(243, 40);
    });
    stroke("#745985", 0.95, pen => {
      pen.moveTo(116, 66);
      pen.quadraticCurveTo(129, 61, 146, 65);
      pen.moveTo(114, 75);
      pen.quadraticCurveTo(135, 69, 151, 75);
      pen.moveTo(115, 83);
      pen.quadraticCurveTo(127, 79, 142, 81);
      pen.moveTo(184, 59);
      pen.quadraticCurveTo(201, 50, 225, 51);
      pen.moveTo(185, 69);
      pen.quadraticCurveTo(199, 62, 216, 61);
      pen.moveTo(184, 79);
      pen.quadraticCurveTo(201, 71, 223, 71);
    });
    stroke("#a47637", 1, pen => {
      pen.moveTo(259, 20);
      pen.bezierCurveTo(260, 11, 272, 9, 277, 16);
      pen.bezierCurveTo(284, 27, 266, 31, 259, 20);
      pen.moveTo(268, 7);
      pen.lineTo(266, 2);
      pen.moveTo(284, 15);
      pen.lineTo(290, 12);
      pen.moveTo(283, 29);
      pen.lineTo(289, 34);
      pen.moveTo(251, 18);
      pen.lineTo(247, 16);
      pen.moveTo(64, 58);
      pen.quadraticCurveTo(70, 51, 76, 56);
      pen.moveTo(68, 68);
      pen.lineTo(73, 67);
    });
  }, []);
  return _jsx("canvas", {
    ref: canvas,
    className: "calendar-sketch",
    width: 640,
    height: 256,
    "aria-hidden": "true"
  });
}
function demoItems(week) {
  const at = (day, time) => timestamp(dayShift(week, day), time);
  const events = [{
    title: "统计小测提交",
    category: "school",
    type: "deadline",
    dueAt: at(0, "23:59"),
    group: "应用统计"
  }, {
    title: "项目周会",
    category: "internship",
    type: "event",
    startAt: at(1, "10:00"),
    endAt: at(1, "11:30"),
    group: "产品实习"
  }, {
    title: "算法练习",
    category: "learning",
    type: "study_task",
    startAt: at(2, "14:00"),
    endAt: at(2, "15:30"),
    durationMinutes: 90,
    group: "数据结构"
  }, {
    title: "课程报告提交",
    category: "school",
    type: "deadline",
    dueAt: at(3, "18:00"),
    group: "市场营销"
  }, {
    title: "实习导师沟通",
    category: "internship",
    type: "event",
    startAt: at(4, "15:00"),
    endAt: at(4, "16:30"),
    group: "产品实习"
  }, {
    title: "阅读产品案例",
    category: "learning",
    type: "study_task",
    durationMinutes: 45,
    group: "产品设计"
  }, {
    title: "整理英语词汇笔记",
    category: "learning",
    type: "study_task",
    durationMinutes: 30,
    group: "英语表达"
  }, {
    title: "复盘动态规划",
    category: "learning",
    type: "study_task",
    durationMinutes: 45,
    group: "数据结构"
  }];
  return events.map((event, i) => ({
    ...event,
    id: "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
    source: "demo",
    done: i === 7
  }));
}
function CalendarGrid({
  records,
  date: anchor,
  view,
  today,
  open,
  openWeek
}) {
  const monthly = view === "month";
  const first = monthly ? weekOf(monthStart(anchor)) : weekOf(anchor);
  const last = monthly ? dayShift(weekOf(dayShift(moveMonth(monthStart(anchor), 1), -1)), 6) : dayShift(first, 6);
  const days = [];
  for (let date = first; date <= last; date = dayShift(date, 1)) days.push(date);
  return _jsxs("div", {
    className: monthly ? "month-agenda" : "week-agenda",
    "aria-label": monthly ? "本月事项" : "本周事项",
    children: [monthly && weekdays.map(day => _jsx("div", {
      className: "month-weekday",
      children: day
    }, day)), days.map((date, i) => {
      const entries = records.filter(item => {
        if (item.done) return false;
        if (itemDay(item) === date) return true;
        if (item.type === "deadline" || !item.startAt || !item.endAt) return false;
        const end = localDate(item.endAt);
        return localDate(item.startAt) < date && (date < end || date === end && localClock(item.endAt) !== "00:00");
      }).sort((a, b) => (Date.parse(a.startAt ?? a.dueAt ?? "") || 0) - (Date.parse(b.startAt ?? b.dueAt ?? "") || 0));
      const dateClass = "agenda-day" + (date === today ? " agenda-today" : "") + (monthly && monthStart(date) !== monthStart(anchor) ? " outside-month" : "");
      return _jsxs("section", {
        className: dateClass,
        "aria-label": dateName(date) + " " + weekdays[i % 7],
        children: [monthly ? _jsx("button", {
          className: "month-date",
          onClick: () => openWeek(date),
          "aria-label": "查看" + dateName(date) + "所在周",
          children: Number(date.slice(8))
        }) : _jsxs("div", {
          className: "day-heading",
          children: [_jsx("span", {
            children: weekdays[i]
          }), _jsx("strong", {
            children: Number(date.slice(8))
          })]
        }), _jsxs("div", {
          className: "day-items",
          children: [(monthly ? entries.slice(0, 3) : entries).map(item => _jsxs("button", {
            className: "day-item " + item.category,
            onClick: () => open(item),
            children: [_jsx("span", {
              className: "event-dot"
            }), _jsx("span", {
              children: item.title
            })]
          }, item.id)), monthly && entries.length > 3 && _jsxs("button", {
            className: "more-items",
            onClick: () => openWeek(date),
            children: ["\u53E6\u6709 ", entries.length - 3, " \u9879"]
          })]
        })]
      }, date);
    })]
  });
}
function LearningList({
  rows,
  open,
  onToggle,
  onAdd
}) {
  const done = rows.filter(item => item.done).length;
  const unfinished = rows.length - done;
  const groups = [{
    label: "待安排",
    list: rows.filter(item => !item.done && !item.startAt)
  }, {
    label: "已安排",
    list: rows.filter(item => !item.done && item.startAt)
  }, {
    label: "已完成",
    list: rows.filter(item => item.done)
  }];
  return _jsxs("section", {
    className: "panel learning-panel",
    id: "learning",
    children: [_jsxs("div", {
      className: "section-heading",
      children: [_jsxs("div", {
        children: [_jsx("span", {
          className: "section-icon",
          children: _jsx(BookOpen, {
            size: 20
          })
        }), _jsxs("div", {
          children: [_jsx("h2", {
            children: "\u81EA\u4E3B\u5B66\u4E60"
          }), _jsxs("p", {
            children: [unfinished, " \u9879\u8FDB\u884C\u4E2D", done ? " · " + done + " 项完成" : ""]
          })]
        })]
      }), _jsx("button", {
        className: "icon-button bordered",
        "aria-label": "\u6DFB\u52A0\u5B66\u4E60\u4EFB\u52A1",
        onClick: onAdd,
        children: _jsx(Plus, {
          size: 20
        })
      })]
    }), _jsxs("div", {
      className: "learning-body",
      children: [rows.length === 0 && _jsxs("div", {
        className: "empty-learning",
        children: [_jsx(Inbox, {
          size: 30
        }), _jsx("p", {
          children: "\u8FD8\u6CA1\u6709\u5B66\u4E60\u8BA1\u5212"
        }), _jsx("button", {
          className: "text-button",
          onClick: onAdd,
          children: "\u6DFB\u52A0\u7B2C\u4E00\u4E2A\u4EFB\u52A1"
        })]
      }), groups.filter(group => group.list.length).map(group => _jsxs("div", {
        className: "study-group",
        children: [_jsxs("h3", {
          children: [group.label, " ", _jsx("span", {
            children: group.list.length
          })]
        }), group.list.map(item => _jsxs("div", {
          className: "study-row " + (item.done ? "finished" : ""),
          children: [_jsx("button", {
            className: "study-check",
            onClick: () => onToggle(item),
            "aria-label": (item.done ? "重新打开" : "完成") + item.title,
            children: item.done && _jsx(Check, {
              size: 15
            })
          }), _jsxs("button", {
            className: "study-item",
            onClick: () => open(item),
            children: [_jsx("strong", {
              children: item.title
            }), _jsxs("span", {
              children: [item.group ? item.group + " · " : "", item.startAt ? describeTime(item) : item.durationMinutes ? item.durationMinutes + " 分钟" : "待安排"]
            })]
          })]
        }, item.id))]
      }, group.label))]
    }), rows.length > 0 && _jsxs("div", {
      className: "progress-card",
      children: [_jsxs("div", {
        children: [_jsxs("span", {
          children: [_jsx(CircleCheck, {
            size: 17
          }), " \u5DF2\u5B8C\u6210"]
        }), _jsxs("strong", {
          children: [done, " / ", rows.length]
        })]
      }), _jsx("progress", {
        value: done,
        max: rows.length,
        "aria-label": "\u5B66\u4E60\u8FDB\u5EA6"
      })]
    })]
  });
}
export default function PlannerBoard({
  today,
  cloud,
  publicDemo = false
}) {
  const [anchor, setAnchor] = useState(today);
  const [view, setView] = useState("week");
  const [records, setRecords] = useState([]);
  const [revision, setRevision] = useState(0);
  const [ready, setReady] = useState(false);
  const [demo, setDemo] = useState(true);
  const [filter, setFilter] = useState([...filters]);
  const [tab, setTab] = useState("calendar");
  const [edit, setEdit] = useState();
  const [detail, setDetail] = useState();
  const [importMode, setImportMode] = useState();
  const [toast, setToast] = useState("");
  const showDemo = demo && records.length === 0;
  const displayed = showDemo ? demoItems(weekOf(today)) : records;
  const week = weekOf(anchor);
  const periodStart = view === "week" ? week : monthStart(anchor);
  const periodEnd = view === "week" ? dayShift(week, 6) : dayShift(moveMonth(periodStart, 1), -1);
  const period = displayed.filter(item => {
    const date = itemDay(item);
    return date && date >= periodStart && date <= periodEnd && !item.done;
  });
  const study = displayed.filter(item => item.type === "study_task");
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (cloud) {
          const response = await fetch("/api/board", {
            cache: "no-store"
          });
          if (!response.ok) throw new Error("云端看板暂不可用，请刷新重试。");
          const result = await response.json();
          if (active) {
            setRecords(result.items);
            setRevision(result.revision);
            setDemo(!result.items.length && result.revision === 0);
          }
        } else {
          const raw = localStorage.getItem(localKey);
          if (raw && active) {
            setRecords(itemSchema.array().parse(JSON.parse(raw)));
            setDemo(false);
          }
        }
      } catch (error) {
        if (active) {
          setToast(error instanceof Error ? error.message : "看板读取失败。");
          return;
        }
      }
      if (active) setReady(true);
    }
    void load();
    return () => {
      active = false;
    };
  }, [cloud]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 7000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const save = async (next, message) => {
    if (!ready) {
      setToast("看板还未读取完成。");
      return false;
    }
    try {
      if (cloud) {
        const response = await fetch("/api/board", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            revision,
            items: next
          })
        });
        const result = await response.json();
        if (response.status === 409) {
          const refreshed = await fetch("/api/board", {
            cache: "no-store"
          });
          if (refreshed.ok) {
            const latest = await refreshed.json();
            setRecords(latest.items);
            setRevision(latest.revision);
          }
        }
        if (!response.ok) throw new Error(result.error || "保存失败，请重试。");
        setRevision(result.revision);
      } else {
        localStorage.setItem(localKey, JSON.stringify(next));
      }
      setRecords(next);
      setDemo(false);
      setToast(message);
      return true;
    } catch (error) {
      setToast(error instanceof Error ? error.message : "保存失败，请重试。");
      return false;
    }
  };
  function open(item) {
    const {
      id: _id,
      done: _done,
      ...draft
    } = item;
    setEdit({
      initial: item.source === "demo" ? {
        ...draft,
        source: "manual"
      } : draft,
      item: item.source === "demo" ? undefined : item
    });
  }
  function add(type) {
    setEdit({
      initial: {
        title: "",
        category: type === "study_task" ? "learning" : "internship",
        type,
        source: "manual",
        date: type === "event" ? anchor : undefined
      }
    });
  }
  function toggle(item) {
    const message = item.done ? "任务已重新打开" : "已记录学习完成";
    if (item.source === "demo") void save([{
      ...item,
      id: crypto.randomUUID(),
      done: !item.done,
      source: "manual"
    }], message);else void save(records.map(row => row.id === item.id ? {
      ...row,
      done: !row.done
    } : row), message);
  }
  const periodType = view === "week" ? "周" : "月";
  const periodLabel = view === "week" ? weekName(week) : monthName(anchor);
  function navigate(direction) {
    setAnchor(date => view === "week" ? dayShift(date, direction * 7) : moveMonth(date, direction));
  }
  return _jsxs("div", {
    className: "planner",
    children: [_jsx("header", {
      className: "topbar",
      children: _jsxs("div", {
        className: "top-inner",
        children: [_jsxs("a", {
          className: "brand",
          href: "./",
          "aria-label": "\u53D9\u65F6\u9996\u9875",
          children: [_jsx("span", {
            className: "brand-signet",
            "aria-hidden": "true"
          }), _jsx("strong", {
            children: "\u53D9\u65F6"
          })]
        }), _jsxs("div", {
          className: "top-actions",
          children: [_jsx("button", {
            className: "text-button conversation",
            disabled: !ready,
            onClick: () => setImportMode("ai"),
            children: "\u622A\u56FE\u4E0E\u804A\u5929"
          }), _jsxs("button", {
            className: "button primary",
            disabled: !ready,
            onClick: () => setImportMode("file"),
            children: [_jsx(Upload, {
              size: 16
            }), "\u5BFC\u5165"]
          })]
        })]
      })
    }), _jsxs("main", {
      className: "dashboard",
      children: [publicDemo && _jsx("p", {
        className: "preview-mode",
        children: "\u516C\u5F00\u8BD5\u7528 \xB7 \u6570\u636E\u4FDD\u5B58\u5728\u5F53\u524D\u6D4F\u89C8\u5668"
      }), _jsxs("div", {
        className: "hero",
        children: [_jsxs("div", {
          className: "hero-text",
          children: [_jsx("h1", {
            children: "\u6211\u7684\u65E5\u7A0B"
          }), _jsxs("div", {
            className: "period-notes",
            "aria-label": "\u5F53\u524D\u65F6\u6BB5\u6982\u89C8",
            children: [_jsxs("span", {
              children: ["\u622A\u6B62 ", _jsx("strong", {
                children: period.filter(item => item.category === "school" && item.type === "deadline").length
              })]
            }), _jsxs("span", {
              children: ["\u5B9E\u4E60 ", _jsx("strong", {
                children: period.filter(item => item.category === "internship").length
              })]
            }), _jsxs("span", {
              children: ["\u5B66\u4E60\u5F85\u529E ", _jsx("strong", {
                children: study.filter(item => !item.done).length
              })]
            })]
          })]
        }), _jsx(CalendarSketch, {})]
      }), showDemo && _jsxs("div", {
        className: "demo-note",
        children: [_jsx("span", {
          children: "\u793A\u4F8B\u6570\u636E"
        }), _jsx("button", {
          className: "text-button",
          onClick: () => setDemo(false),
          children: "\u9690\u85CF\u793A\u4F8B"
        })]
      }), _jsxs("div", {
        className: "mobile-tabs",
        role: "group",
        "aria-label": "\u5207\u6362\u770B\u677F",
        children: [_jsxs("button", {
          className: tab === "calendar" ? "selected" : "",
          onClick: () => setTab("calendar"),
          children: [_jsx(CalendarDays, {
            size: 18
          }), "\u65E5\u5386"]
        }), _jsxs("button", {
          className: tab === "learning" ? "selected" : "",
          onClick: () => setTab("learning"),
          children: [_jsx(BookOpen, {
            size: 18
          }), "\u5B66\u4E60"]
        })]
      }), _jsxs("div", {
        className: "panels mobile-" + tab,
        children: [_jsxs("section", {
          className: "panel calendar-panel",
          id: "calendar",
          children: [_jsxs("div", {
            className: "section-heading calendar-heading",
            children: [_jsx("h2", {
              children: periodLabel
            }), _jsxs("div", {
              className: "week-nav",
              children: [_jsx("button", {
                className: "icon-button bordered",
                "aria-label": "上一" + periodType,
                onClick: () => navigate(-1),
                children: _jsx(ChevronLeft, {
                  size: 17
                })
              }), _jsx("button", {
                className: "button secondary current-week",
                onClick: () => setAnchor(today),
                children: "本" + periodType
              }), _jsx("button", {
                className: "icon-button bordered",
                "aria-label": "下一" + periodType,
                onClick: () => navigate(1),
                children: _jsx(ChevronRight, {
                  size: 17
                })
              })]
            })]
          }), _jsxs("div", {
            className: "calendar-tools",
            children: [_jsxs("div", {
              className: "view-switch",
              role: "group",
              "aria-label": "\u65E5\u5386\u89C6\u56FE",
              children: [_jsx("button", {
                "aria-pressed": view === "week",
                onClick: () => setView("week"),
                children: "\u5468\u89C6\u56FE"
              }), _jsx("button", {
                "aria-pressed": view === "month",
                onClick: () => setView("month"),
                children: "\u6708\u89C6\u56FE"
              })]
            }), _jsxs("button", {
              className: "button secondary add-event",
              onClick: () => add("event"),
              disabled: !ready,
              children: [_jsx(Plus, {
                size: 16
              }), "\u6DFB\u52A0\u4E8B\u9879"]
            })]
          }), _jsx("div", {
            className: "calendar-filters",
            children: _jsx("div", {
              children: filters.map(category => _jsxs("button", {
                className: "filter-pill " + category + (filter.includes(category) ? " active" : ""),
                "aria-pressed": filter.includes(category),
                onClick: () => setFilter(previous => previous.includes(category) ? previous.filter(value => value !== category) : [...previous, category]),
                children: [_jsx("span", {}), category === "learning" ? "学习" : categories[category]]
              }, category))
            })
          }), _jsx(CalendarGrid, {
            records: displayed.filter(item => filter.includes(item.category)),
            date: anchor,
            view: view,
            today: today,
            open: setDetail,
            openWeek: date => {
              setAnchor(date);
              setView("week");
            }
          })]
        }), _jsx(LearningList, {
          rows: study,
          open: open,
          onToggle: toggle,
          onAdd: () => add("study_task")
        })]
      })]
    }), detail && _jsx(ItemDetails, {
      item: detail,
      close: () => setDetail(undefined),
      edit: () => {
        setDetail(undefined);
        open(detail);
      }
    }), edit && _jsx(ItemEditor, {
      initial: edit.initial,
      item: edit.item,
      records: records,
      save: save,
      close: () => setEdit(undefined)
    }), importMode && _jsx(ImportEditor, {
      records: records,
      save: save,
      close: () => setImportMode(undefined),
      initiallyAi: importMode === "ai",
      cloud: cloud
    }), toast && _jsxs("div", {
      className: "toast",
      role: "status",
      children: [toast, _jsx("button", {
        className: "icon-button",
        "aria-label": "\u5173\u95ED\u72B6\u6001\u63D0\u793A",
        onClick: () => setToast(""),
        children: _jsx(X, {
          size: 18
        })
      })]
    })]
  });
}