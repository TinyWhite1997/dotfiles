import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { checking, closeOverlay, exec, focused, panes, props, run, spaces, theme } from "herdr";

const ADJECTIVES = [
  "amber", "bold", "bright", "calm", "clear", "cool", "crisp", "eager",
  "fair", "fast", "gentle", "glad", "golden", "grand", "green", "happy",
  "keen", "kind", "light", "lively", "lucky", "merry", "mild", "neat",
  "quiet", "rapid", "silver", "soft", "sunny", "swift", "warm", "wise",
];
const NOUNS = [
  "badger", "birch", "brook", "cedar", "cloud", "coral", "crane", "dawn",
  "deer", "dune", "elm", "falcon", "fern", "finch", "forest", "fox",
  "grove", "heron", "hill", "lake", "lark", "leaf", "maple", "meadow",
  "moon", "otter", "owl", "pine", "river", "robin", "star", "willow",
];

export default class WorktrunkSpace extends View {
  init(_props, cx) {
    this.error = "";
    this.branch = "";
    if (checking()) return;
    const focus = focused();
    const space = spaces().find(space => space.id === focus?.space) ?? spaces().find(space => space.active);
    if (!space) {
      this.error = "Select a space in a Git repository first.";
      return;
    }
    this.machine = space.machine;
    const tabs = new Set(space.tabs.map(tab => tab.id));
    this.folder = (focus?.space === space.id && focus.cwd)
      || panes().find(pane => tabs.has(pane.tab) && pane.cwd)?.cwd
      || space.folder;
    this.branch = "weikai/" + [ADJECTIVES, NOUNS, NOUNS]
      .map(words => words[Math.floor(Math.random() * words.length)]).join("-");
    cx.spawn(async (cx) => {
      try {
        await this.create();
        closeOverlay(props().overlay);
      } catch (error) {
        this.error = String(error);
        cx.notify();
      }
    });
  }

  async execute(command, args) {
    const result = await exec(command, args, { cwd: this.folder, on: this.machine, timeout: 600_000 });
    if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || `${command} exited with code ${result.code}.`);
    return result.stdout;
  }

  async create() {
    // Worktrunk is git-wt on Windows; wt there belongs to Windows Terminal.
    const command = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(this.folder) ? "git-wt" : "wt";
    const base = (await this.execute(command, ["config", "state", "default-branch"])).trim();
    const [remote, ref] = (await this.execute("git", [
      "for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)", `refs/heads/${base}`,
    ])).trim().split("\0");
    if (!remote || !ref) throw new Error(`Default branch ${base} needs a remote upstream before creating a worktree.`);
    await this.execute("git", ["fetch", "--no-tags", remote, ref]);
    const commit = (await this.execute("git", ["rev-parse", "--verify", "FETCH_HEAD^{commit}"])).trim();
    await this.execute(command, ["switch", "-c", this.branch, "--base", commit, "--no-cd", "--yes"]);
    const list = await this.execute("git", ["worktree", "list", "--porcelain", "-z"]);
    const fields = list.split("\0\0").map(block => block.split("\0"))
      .find(fields => fields.includes(`branch refs/heads/${this.branch}`));
    const folder = fields?.find(field => field.startsWith("worktree "))?.slice(9);
    if (!folder) throw new Error(`Created ${this.branch}, but could not find its worktree directory.`);
    run("space.new", { name: this.branch, folder, machine: this.machine ?? "", focus: true });
  }

  render() {
    const t = theme();
    return v_flex().p(20).gap(12).bg(t.popover).text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child("New Worktrunk space"))
      .child(div().text_color(t.muted).child(this.branch))
      .child(div().text_color(this.error ? t.blocked : t.muted)
        .child(this.error || `Fetching the latest default branch and creating on ${this.machine ?? "this computer"}...`));
  }
}
