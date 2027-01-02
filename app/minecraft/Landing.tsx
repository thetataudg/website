"use client";

import { useEffect, useState } from "react";

import Commands from "./Commands";
import { ADVANCEMENTS, GameProvider, LOOT, useGame } from "./game";
import Hero from "./Hero";
import Join from "./Join";
import Jukebox from "./Jukebox";
import Mods from "./Mods";
import styles from "./minecraft.module.css";
import OreSeam from "./OreSeam";
import Spawn from "./Spawn";
import StoreFront from "./StoreFront";
import { api, type ServerInfo } from "./types";
import { texture } from "./ui";
import { useMembership } from "./useMembership";
import WorldMap from "./WorldMap";

export default function Landing() {
  return (
    <GameProvider>
      <Page />
      <Pouch />
    </GameProvider>
  );
}

function Page() {
  const { music } = useGame();
  const membership = useMembership();
  /// Browsers only let a page make noise once somebody has clicked on it.
  const [touched, setTouched] = useState(false);
  const [server, setServer] = useState<ServerInfo | null>(null);

  useEffect(() => {
    const load = () =>
      void api<ServerInfo>("/api/minecraft/server")
        .then(setServer)
        .catch(() => {
          /* the page is fine without the player count */
        });
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const touch = () => setTouched(true);
    window.addEventListener("click", touch, { once: true });
    window.addEventListener("keydown", touch, { once: true });
    return () => {
      window.removeEventListener("click", touch);
      window.removeEventListener("keydown", touch);
    };
  }, []);

  const address = server?.address ?? "play.ttdg.org";
  return (
    <>
      <main data-minecraft-ui>
        <Hero server={server} address={address} />
        <OreSeam layer="surface" />
        <Spawn />
        <OreSeam layer="stone" />
        <Commands membership={membership} server={server} />
        <StoreFront />
        {server?.map && <WorldMap url={server.map} />}
        <OreSeam layer="deep" />
        <Join server={server} address={address} membership={membership} />
        <OreSeam layer="deep" />
        <Mods />
        <OreSeam layer="bedrock" />
        <Advancements />
      </main>
      {music && touched && <Jukebox />}
    </>
  );
}

function Advancements() {
  const { done } = useGame();
  return (
    <section id="advancements" className={`${styles.layer} ${styles.bedrock}`}>
      <div className={styles.inner}>
        <h2 className={styles.heading}>
          Advancements {done.length}/{ADVANCEMENTS.length}
        </h2>
        <ul className={styles.advancements}>
          {ADVANCEMENTS.map((item) => (
            <li key={item.id} data-done={done.includes(item.id)}>
              <span className={styles.frame}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={texture(item.icon)} alt="" className={styles.pixel} />
              </span>
              <div>
                <h3>
                  {item.title}
                  {done.includes(item.id) && <span className={styles.srOnly}> (done)</span>}
                </h3>
                <p>{item.how}</p>
              </div>
            </li>
          ))}
        </ul>
        <footer className={styles.footer}>
          <p>
            Block art: <a href="/minecraft/textures/LICENSE.txt">Minecraft Wiki&apos;s block texture catalog</a>. Sounds:{" "}
            <a href="/minecraft/sounds/LICENSE.txt">Minecraft&apos;s block sound catalog</a> and{" "}
            <a href="/minecraft/sounds/ui/LICENSE.txt">Minecraft Wiki&apos;s UI sound catalog</a>. Music:{" "}
            <a href="https://soundcloud.com/c418">C418</a>.
          </p>
          <p>Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</p>
        </footer>
      </div>
    </section>
  );
}

/// What the visitor has mined on the way down.
function Pouch() {
  const { loot } = useGame();
  const held = LOOT.filter((item) => loot[item]);
  if (!held.length) return null;
  return (
    <ul aria-label="Ore you've mined" className={styles.pouch}>
      {held.map((item) => (
        <li key={item} title={item.replace(/_/g, " ")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={texture(`item_${item}`)} alt={item.replace(/_/g, " ")} className={styles.pixel} />
          <span key={loot[item]}>{loot[item]}</span>
        </li>
      ))}
    </ul>
  );
}
