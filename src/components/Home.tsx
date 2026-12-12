import { useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Anchor, BookOpen, Trophy, ChevronDown, Check, ChevronLeft, ChevronRight, Dices, DoorOpen, Hash,
  Map as MapIcon, Play, RotateCcw, ZoomIn, Sailboat, UserRound, UsersRound, X, Hexagon, Flag,
} from "lucide-react";
import { createNumberRoom, createRoom, ROOM_CODE, roomPath } from "../client/http";
import { useRecentRoom } from "../client/recentRoom";
import { mapsForSeats, PLAYABLE_MAPS } from "../shared/maps";
import { SCORE_GOALS, WINNING_SCORE, type ScoreGoal } from "../shared/model";
import { ModePicker } from "./IslandModes";
import type { IslandMode, RollInterval, SeatCount } from "../shared/model";
import type { JoinedSession } from "../shared/protocol";
import { IslandSilhouette, MapPreview } from "./IslandBoard";

const SEAT_OPTIONS = [4, 5, 6, 7, 8] as const satisfies readonly SeatCount[];
const GAMES = [{ id: "island", name: "Island Market" }, { id: "number-cove", name: "Number Cove" }] as const;

export function Home({ created, open }: { created: (session: JoinedSession) => void; open: (url: string) => void }) {
  const recentRoom = useRecentRoom();
  const [inspecting, setInspecting] = useState(false);
  const [game, setGame] = useState<(typeof GAMES)[number]["id"]>("island");
  const [seatCount, setSeatCount] = useState<SeatCount>(4);
  const [goal, setGoal] = useState<ScoreGoal>(WINNING_SCORE);
  const [mode, setMode] = useState<IslandMode>("classic");
  const [interval, setIntervalSeconds] = useState<RollInterval>(5);
  const [mapId, setMapId] = useState(PLAYABLE_MAPS[0].id);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [pending, setPending] = useState<"practice" | "room" | null>(null);
  const busy = pending !== null;
  const joinDialog = useRef<HTMLDialogElement>(null);
  const details = useRef<HTMLDialogElement>(null);
  const guide = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [joinError, setJoinError] = useState("");
  const maps = mapsForSeats(seatCount);
  const map = maps.find((option) => option.id === mapId) ?? maps[0];
  const create = async (practice = false) => {
    if (busy) return;
    if (!practice && !name.trim()) {
      setError("请先填写昵称。");
      return;
    }
    setPending(practice ? "practice" : "room");
    setError("");
    try {
      const session = game === "island"
        ? await createRoom(name.trim() || "岛主", map.id, seatCount, practice, { mode, goal, ...(mode === "rush" && { interval }) })
        : await createNumberRoom(name.trim(), seatCount);
      created(session);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "暂时无法创建房间。");
      setPending(null);
    }
  };
  function join(event: FormEvent) {
    event.preventDefault();
    const code = target.trim().toUpperCase();
    if (ROOM_CODE.test(code)) {
      open(roomPath(code));
      return;
    }
    try {
      const url = new URL(target.trim(), location.origin);
      const path = /^\/room\/([a-z0-9]{8})(\/screen)?\/?$/i.exec(url.pathname);
      if (url.origin !== location.origin || !path || !ROOM_CODE.test(path[1].toUpperCase())) throw new Error();
      open(url.pathname + url.search);
    } catch {
      setJoinError("请输入 8 位房间号或本站邀请链接。");
    }
  }
  const island = game === "island";
  const canPractice = island && seatCount === 4;
  function stepMap(direction: number) {
    const next = (maps.indexOf(map) + direction + maps.length) % maps.length;
    setMapId(maps[next].id);
  }

  const mapInfo = <p className="map-description">{map.description}</p>;
  return <main className="home-shell" data-game={game} data-mode={island ? mode : undefined} data-map={island ? map.id : undefined}>
    <div className="home-tools">
      <button type="button" className="sea-button guide-open" aria-label="玩法指南" onClick={() => guide.current?.showModal()}>
        <BookOpen /><span>玩法指南</span>
      </button>
      {recentRoom && <a className="sea-button return-room" aria-label="返回牌桌" href={roomPath(recentRoom)} title={recentRoom}>
        <RotateCcw /><span>返回牌桌</span>
      </a>}
    </div>
    <button type="button" className="sea-button join-open" disabled={busy} onClick={() => joinDialog.current?.showModal()}>
      <DoorOpen />加入房间
    </button>
    <form className="home-panel" aria-label="开局设置" onSubmit={event => { event.preventDefault(); void create(); }}>
      <fieldset className="game-options">
        <legend className="sr-only">选择游戏</legend>
        {GAMES.map(option => <label key={option.id} className="home-option">
          <input type="radio" name="game" aria-label={option.name} value={option.id} checked={game === option.id}
            disabled={busy} onChange={() => { setGame(option.id); setError(""); }} />
          <span>{option.id === "island" ? <><Sailboat />海岛建造</> : <><Hash />海岛猜数</>}</span>
        </label>)}
      </fieldset>
      <div className="home-stage">
        {island ? <div className="home-visual">
          <div className="map-glance">
            <MapPreview key={map.id} map={map} />
            <button type="button" className="inspect-map" aria-label="放大地图并查看介绍"
              onClick={() => { setInspecting(true); details.current?.showModal(); }}><ZoomIn /></button>
          </div>
        </div> : <div className="cove-preview" aria-hidden="true">
          <span>3</span><span>?</span><span>7</span>
        </div>}
      </div>
      <section className="map-brief" aria-live="polite">
        {island ? <>
          <div className="map-index">
            <span>{String(maps.indexOf(map) + 1).padStart(2, "0")} / {String(maps.length).padStart(2, "0")}</span>
            <Flag size={16} fill="currentColor" />{map.focus}
          </div>
          <div className="map-heading">
            <button className="sea-button" type="button" aria-label="上一张地图" disabled={busy} onClick={() => stepMap(-1)}><ChevronLeft /></button>
            <h2>{map.name}</h2>
            <button className="sea-button" type="button" aria-label="下一张地图" disabled={busy} onClick={() => stepMap(1)}><ChevronRight /></button>
          </div>
          <div className="map-stats"><span>{map.focus}</span><Hexagon />{map.tiles.length} 块地 <Anchor />{map.ports.length} 个港口</div>
          {mapInfo}
        </> : <>
          <h2>海岛猜数</h2>
          <p className="cove-guide">{coveGuide}</p>
        </>}
      </section>
      {island && <fieldset className="map-picker">
        <legend className="sr-only">选择地图</legend>
        {maps.map(option => <label key={option.id} className="map-option" data-selected={map.id === option.id}>
          <input type="radio" name="map" value={option.id} checked={map.id === option.id}
            aria-label={option.name} disabled={busy} onChange={() => setMapId(option.id)} />
          <IslandSilhouette map={option} />
          <strong>{option.name}</strong>
          {map.id === option.id && <Check className="map-check" />}
        </label>)}
      </fieldset>}
      <div className="home-settings">
        {island && <ModePicker mode={mode} interval={interval} change={setMode} speed={setIntervalSeconds} busy={busy} />}
        <fieldset className="seat-options" aria-label="独立席位">
          <legend>玩家人数</legend>
          {SEAT_OPTIONS.map(count => <label key={count} className="home-option">
            <input type="radio" name="seat-count" value={count} checked={seatCount === count}
              disabled={busy} onChange={() => { setSeatCount(count); setError(""); }} />
            <span>{count} 人</span>
          </label>)}
        </fieldset>
        {island && seatCount > 4 && mode !== "rush" && <p className="room-rules" aria-live="polite">
          <strong>{seatCount >= 7 ? "实验房规" : "配对规则"}</strong>
          <span>主玩家行动后，配对玩家接着行动。试玩限 4 人。</span>
        </p>}
        <div className="name-goal">
          <label className="field player-name">
            <span><UserRound />昵称</span>
            <input name="name" autoComplete="nickname" value={name} onChange={event => { setName(event.target.value); setError(""); }}
              placeholder={canPractice ? "输入昵称，试玩可留空" : "请输入昵称"} maxLength={18} required disabled={busy} />
          </label>
          {island && <label className="goal-select" title="获胜分数">
            <Trophy aria-hidden="true" />
            <select aria-label="获胜分数" value={goal} disabled={busy} onChange={e => setGoal(Number(e.target.value) as ScoreGoal)}>
              {SCORE_GOALS.map(value => <option key={value} value={value}>{value} 分</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>}
        </div>
        {island && goal > WINNING_SCORE && <p className="goal-note">加长局 · 6 张资源可办庆典，得 1 分。</p>}
        {error && <p className="error-message" role="alert">{error}</p>}
        <div className="home-start">
          {canPractice && <button type="button" className="play-button" disabled={busy}
            onClick={() => void create(true)}><Play fill="currentColor" />{pending === "practice" ? "开局中…" : "单人试玩"}</button>}
          <button type="submit" className="play-button create-button" disabled={busy}>
            <UsersRound />{pending === "room" ? "创建中…" : "创建房间"}
          </button>
        </div>
      </div>
    </form>
    <dialog className="home-dialog map-details" ref={details} onClose={() => setInspecting(false)} aria-labelledby="details-heading">
      <button type="button" className="close-dialog" aria-label="关闭" onClick={() => details.current?.close()}><X /></button>
      <h2 id="details-heading"><MapIcon />{map.name}</h2>
      {inspecting && <MapPreview map={map} zoomable />}
      <strong className="map-focus">{map.focus}</strong>{mapInfo}
    </dialog>
    <dialog className="home-dialog" ref={joinDialog} aria-labelledby="join-heading" onClose={() => setJoinError("")}>
      <button type="button" className="close-dialog" aria-label="关闭" onClick={() => joinDialog.current?.close()}><X /></button>
      <h2 id="join-heading"><Anchor />加入房间</h2>
      <form id="join-room" onSubmit={join}>
        <label className="field"><span>房间号或邀请链接</span>
          <input value={target} onChange={event => { setTarget(event.target.value); setJoinError(""); }}
            name="room" placeholder="输入 8 位房间号或粘贴链接" autoCapitalize="characters" autoFocus required />
        </label>
        {joinError && <p className="error-message" role="alert">{joinError}</p>}
        <button className="play-button" type="submit">前往房间</button>
      </form>
    </dialog>
    <dialog className="home-dialog" ref={guide} aria-labelledby="guide-heading">
      <button type="button" className="close-dialog" aria-label="关闭" onClick={() => guide.current?.close()}><X /></button>
      <h2 id="guide-heading"><BookOpen />{island ? "海岛集市" : "海岛猜数"}</h2>
      {island ? <>
        <p>和朋友一起开房间，或选 4 人桌，点「单人试玩」和三名电脑玩家练习。先达到 {goal} 分即可获胜。点奖杯可选分数。加长局还能用 6 张资源办庆典，得 1 分。</p>
        <h3><MapIcon />第一次玩</h3>
        <p>先建村，再从村口铺路。全桌按顺序摆完，再倒序摆一次。靠近 6 和 8 的地块更容易产出资源。</p>
        <p>骰子点数和村子旁的地块相同，就能收资源。缺材料时，去集市和朋友交换。建村得 1 分，升级成城市再得 1 分。</p>
        <h3>极速</h3>
        <p>开局摆好后所有人同时行动。每隔 5、8 或 12 秒自动投骰，全员点「提前投」可立即投出。抢同一位置时，先在服务器建成的玩家获得位置，其他人不扣资源。</p>
        <p>每两次投骰之间可打出一张旧卡。掷出 7 时，持有超过 9 张资源的人弃掉一半，向下取整。全桌暂停建造，按顺序轮流移动盗贼。超时由电脑代办。</p>
        <h3>潮汐航线</h3>
        <p>沿用经典回合制。每次掷出非 7 点，商船会根据点数收购两种货物。到集市各交一张，换一张其他资源。即使轮到别人，每人也能换一次。</p>
        <h3><Dices />投骰与交易</h3>
        <p>按住骰子滑动后松手，或开启「摇手机投骰」。点数对应的地块会为相邻村庄和城市提供资源。投出 7 点时，按提示处理弃牌和盗贼。</p>
        <p>在全桌集市向朋友报价，或者和银行、港口换货。在手牌里点发展卡查看效果。刚买的牌要等到下次行动才能打出，胜利点会立即计分。</p>
      </> : <p>{coveGuide}</p>}
    </dialog>
  </main>;
}

const coveGuide = "每人秘密选一个 0 到 10 的整数。全桌提交后一起揭晓，最接近平均数的人各得 1 分。三轮后总分最高者获胜，可以并列。";
