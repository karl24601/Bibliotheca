import {
  BookOpen,
  CloudUpload,
  Settings,
  ChevronRight,
  FolderTree,
  History,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import { authors, children, type Data, type Work } from "./model";
type HomeProps = {
  data: Data;
  recent: string[];
  nav: (i: number) => void;
  open: (w: Work) => void;
  clear: () => void;
  emptyIntro: import("react").ReactNode;
  showBackups: () => void;
  preferences: () => void;
};
export function Home({
  data,
  recent,
  nav,
  open,
  clear,
  emptyIntro,
  showBackups,
  preferences,
}: HomeProps) {
  const { works, topics } = data;
  const people = authors(works, data.aliases);
  const stats = [
    {
      name: "文献",
      value: works.length,
      detail: works.reduce((n, w) => n + w.editions.length, 0) + " 个版本",
      to: 0,
      Icon: BookOpen,
    },
    {
      name: "作者",
      value: people.length,
      detail:
        new Set(people.map((a) => a.nation).filter(Boolean)).size +
        " 个国家和地区",
      to: 7,
      Icon: Users,
    },
    {
      name: "知识领域",
      value: topics.length,
      detail: children(data).length + " 个一级领域",
      to: 8,
      Icon: FolderTree,
    },
  ];
  const index = new Map(works.map((w) => [w.id, w]));
  const panels = [
    {
      title: "我的收藏",
      Icon: Star,
      to: 2,
      rows: works.filter((w) => w.star),
      empty: "暂无收藏",
    },
    {
      title: works.length ? "最近浏览" : "浏览记录",
      Icon: History,
      to: 3,
      rows: recent.map((id) => index.get(id)).filter((w): w is Work => !!w),
      empty: "暂无浏览记录",
    },
  ];
  return (
    <div className={works.length ? "home" : "home homeStart"}>
      {works.length ? (
        <section className="card intro overview" aria-label="馆藏概览">
          <div className="statRow">
            {stats.map(({ name, value, detail, to, Icon }) => (
              <button className="stat" key={name} onClick={() => nav(to)}>
                <span>
                  <Icon />
                  {name}
                </span>
                <strong>{value.toLocaleString("zh-CN")}</strong>
                <small>{detail}</small>
              </button>
            ))}
          </div>
        </section>
      ) : (
        emptyIntro
      )}
      <div className={"homePanels" + (!works.length ? " emptyHome" : "")}>
        {panels.map(({ title, Icon, to, rows, empty }) => (
          <section className="card homePanel" key={title}>
            <div className="between">
              <h2>
                <Icon />
                {title}
                <small>{rows.length}</small>
              </h2>
              <div className="row">
                {to === 3 && !!rows.length && (
                  <button
                    className="icon"
                    onClick={clear}
                    title="清空最近浏览"
                    aria-label="清空最近浏览"
                  >
                    <Trash2 />
                  </button>
                )}
                <button
                  className="seeAll"
                  aria-label={"查看全部" + title}
                  title={title}
                  onClick={() => nav(to)}
                >
                  查看全部
                  <ChevronRight />
                </button>
              </div>
            </div>
            {rows.length ? (
              rows.slice(0, 5).map((w) => {
                const e = w.editions[0];
                return (
                  <button
                    key={w.id}
                    className="homeBook"
                    onClick={() => open(w)}
                  >
                    <span>
                      <b title={e.title}>{e.title}</b>
                      <small title={e.author}>{e.author}</small>
                    </span>
                    <time>{e.year}</time>
                  </button>
                );
              })
            ) : !works.length ? null : (
              <div className="emptyPanel">
                <Icon />
                {empty}
              </div>
            )}
          </section>
        ))}
        {[
          { title: "文献库备份", Icon: CloudUpload, action: showBackups },
          { title: "工作台设置", Icon: Settings, action: preferences },
        ].map(({ title, Icon, action }) => (
          <button
            type="button"
            className="card homePanel homeAction"
            key={title}
            onClick={action}
          >
            <span className="actionName">
              <Icon />
              {title}
            </span>
            <ChevronRight className="homeArrow" />
          </button>
        ))}
      </div>
    </div>
  );
}
