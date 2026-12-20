#!/usr/bin/env python3
"""
Build sanitized, sharded JSON archive + optimized WebP/MP4/MP3/File media
and condensed monthly text digests for 【续费中】夙愿的AI实验室2026.
"""
import concurrent.futures
import html
import json
import os
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse
from PIL import Image, ImageSequence

TZ = timezone(timedelta(hours=8))

ROOT = "/Users/siuserxiaowei/suyuan-ai-lab-2026-archive"
RAW_EXPORT = os.path.join(ROOT, ".raw_export", "wx_export")
RAW_JSON = os.path.join(RAW_EXPORT, "_续费中_夙愿的AI实验室2026_2026-12-20.json")
MEMBERS_JSON = os.path.join(ROOT, ".raw_export", "members.json")
DIGEST_DIR = os.path.join(ROOT, ".raw_export", "monthly_digests")

SITE_DIR = os.path.join(ROOT, "docs")  # GitHub Pages serves cleanly from /docs on main!
DATA_DIR = os.path.join(SITE_DIR, "data")
MONTHS_DIR = os.path.join(DATA_DIR, "months")
MEDIA_DIR = os.path.join(SITE_DIR, "media")
IMG_FULL_DIR = os.path.join(MEDIA_DIR, "images")
IMG_THUMB_DIR = os.path.join(MEDIA_DIR, "thumbs")
VID_DIR = os.path.join(MEDIA_DIR, "videos")
VID_POSTER_DIR = os.path.join(MEDIA_DIR, "posters")
VOICE_DIR = os.path.join(MEDIA_DIR, "voices")
FILES_DIR = os.path.join(MEDIA_DIR, "files")

for d in [DIGEST_DIR, DATA_DIR, MONTHS_DIR, IMG_FULL_DIR, IMG_THUMB_DIR, VID_DIR, VID_POSTER_DIR, VOICE_DIR, FILES_DIR]:
    os.makedirs(d, exist_ok=True)

URL_RE = re.compile(r'https?://[^\s<>"\'\)\]\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+')
WXID_SUFFIX_RE = re.compile(r'（[^（）]*?(?:wxid_|@chatroom|[A-Za-z0-9_-]{3,})[^（）]*?）\s*$')
RAW_WXID_RE = re.compile(r'\bwxid_[a-zA-Z0-9_]+\b')


HISTORICAL_REMARK_ALIASES = {
    "夙愿学长 北京词元共振智能科技有限公司": "夙愿",
    "夙愿学长 北京词元共振 苏鑫清": "夙愿",
    "夙愿学长 北京词元共振": "夙愿",
    "Handsome（人多，回复慢））": "Handsome",
    "Handsome（人多，回复慢）": "Handsome",
    "蓝瑙河 【AIP学员2】\r\r【】": "蓝瑙河",
    "蓝瑙河 【AIP学员2】\n\n【】": "蓝瑙河",
    "蓝瑙河 【AIP学员2】": "蓝瑙河",
    "燕莱【减脂学员18】": "燕莱",
    "薇冷 Violet 黄德翔": "薇冷 Violet.ai",
    "小鱼推的写数分": "夏日微风（Silas）",
    "都督matlab": "都督",
    "闫（yán） 小林": "小林",
}


def replace_remarks(s, remark_replacements):
    if not s or not remark_replacements:
        return s
    for rem, nick in remark_replacements:
        if rem in s:
            s = s.replace(rem, nick)
    return s


def clean_name(display_name, username, member_map, remark_replacements=None):
    if username and username in member_map and member_map[username]:
        name = member_map[username]
    else:
        name = display_name or ""
    # Strip trailing （wxid_...） or （username）
    if "（" in name and name.endswith("）"):
        # wx-cli formats as "Display Name（raw_username）"
        idx = name.rfind("（")
        inner = name[idx + 1:-1]
        if inner == username or inner.startswith("wxid_") or re.fullmatch(r'[A-Za-z0-9_.-]+', inner):
            name = name[:idx].strip()
    name = replace_remarks(name.strip(), remark_replacements or [])
    if not name or name.startswith("wxid_"):
        return "群成员"
    return name


def unesc(s):
    if not s:
        return ""
    return html.unescape(str(s)).strip()


def clean_text(s):
    if not s:
        return ""
    s = unesc(s)
    s = RAW_WXID_RE.sub("群成员", s)
    return s


def strip_xml_tags(s):
    return re.sub(r'<[^>]+>', '', s or '').strip()


def extract_urls(text):
    if not text:
        return []
    found = []
    seen = set()
    for u in URL_RE.findall(text):
        u = u.rstrip('.,;:!?`~，。！？、；：）》」』】')
        if not u or u in seen:
            continue
        low = u.lower()
        if any(skip in low for skip in [
            "support.weixin.qq.com/cgi-bin/mmsupport",
            "support.weixin.qq.com/update",
            "wxapp.tenpay.com/mmpayhb",
            "mp.weixin.qq.com/mp/waerrpage",
            "mmbiz.qpic.cn",
            "wx.qlogo.cn",
            "wxapp.tc.qq.com",
        ]):
            continue
        seen.add(u)
        found.append(u)
    return found


def classify_domain(url):
    try:
        host = urlparse(url).netloc.lower()
        if host.startswith("www."):
            host = host[4:]
    except Exception:
        host = ""
    if "mp.weixin.qq.com" in host:
        return host, "公众号文章"
    if "github.com" in host or "github.io" in host or "huggingface.co" in host:
        return host, "GitHub / 开源"
    if host in ("x.com", "twitter.com") or "fxtwitter.com" in host or "vxtwitter.com" in host:
        return host, "X / Twitter"
    if any(k in host for k in ["feishu.cn", "larkoffice.com", "yuque.com", "notion.so", "notion.site", "ima.qq.com", "docs.qq.com", "shimo.im"]):
        return host, "飞书 / 知识库文档"
    if any(k in host for k in ["youtube.com", "youtu.be", "bilibili.com", "b23.tv", "xiaoyuzhoufm.com", "douyin.com"]):
        return host, "视频 / 播客"
    if any(k in host for k in ["xiaohongshu.com", "xhslink.com", "zhihu.com", "jike.city", "okjike.com", "v2ex.com", "reddit.com"]):
        return host, "社区 / 讨论"
    if any(k in host for k in ["openai.com", "chatgpt.com", "anthropic.com", "claude.ai", "gemini.google.com", "deepseek.com", "cursor.com", "manus.im", "vercel.app", "cloudflare.com", "openrouter.ai", "siliconflow", "coze.", "dify.", "n8n."]):
        return host, "AI 工具与平台"
    return host or "unknown", "工具与网页"


def parse_xml_safe(xml_str):
    if not xml_str or "<!DOCTYPE" in xml_str or "<!ENTITY" in xml_str:
        return None
    try:
        return ET.fromstring(xml_str)
    except Exception:
        # Try wrapping or cleaning control chars
        cleaned = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', xml_str)
        try:
            return ET.fromstring(cleaned)
        except Exception:
            return None


def parse_system_msg(raw, member_map=None, remark_replacements=None):
    if not raw:
        return ""
    member_map = member_map or {}
    remark_replacements = remark_replacements or []
    if "<sysmsg" in raw:
        root = parse_xml_safe(raw)
        if root is not None:
            tmpl = root.findtext(".//template") or ""
            links = {}
            for lk in root.findall(".//link"):
                lname = lk.attrib.get("name", "")
                plain = lk.findtext("plain")
                if plain:
                    links[lname] = plain
                else:
                    nicks = []
                    for mem in lk.findall(".//member"):
                        u = (mem.findtext("username") or "").strip()
                        n = member_map.get(u) if u and u in member_map else (mem.findtext("nickname") or "").strip()
                        n = replace_remarks(n, remark_replacements)
                        if n:
                            nicks.append(n)
                    if nicks:
                        links[lname] = "、".join(nicks)
            def repl(m):
                key = m.group(1)
                return links.get(key, "")
            res = re.sub(r'\$([a-zA-Z0-9_]+)\$', repl, tmpl)
            res = clean_text(replace_remarks(res, remark_replacements))
            if res:
                return res
    # Strip tags fallback
    txt = strip_xml_tags(raw)
    return clean_text(replace_remarks(txt, remark_replacements))[:300]


def parse_pat_msg(raw_xml, member_map=None, remark_replacements=None):
    member_map = member_map or {}
    remark_replacements = remark_replacements or []
    root = parse_xml_safe(raw_xml)
    if root is not None:
        tpl = root.findtext(".//patinfo/template")
        if tpl:
            def repl(m):
                uid = m.group(1)
                return member_map.get(uid, "群成员")
            s = re.sub(r'\$\{([^}]+)\}', repl, tpl)
            return clean_text(replace_remarks(s, remark_replacements))
        t = root.findtext(".//title")
        if t:
            return clean_text(replace_remarks(t, remark_replacements))
    return "拍了拍"


def parse_channel_video(raw_xml):
    root = parse_xml_safe(raw_xml)
    if root is None:
        return {"author": "", "desc": "", "duration": 0}
    ff = root.find(".//finderFeed")
    if ff is None:
        return {"author": "", "desc": "", "duration": 0}
    author = clean_text(ff.findtext("nickname") or "")
    desc = clean_text(ff.findtext("desc") or "")
    dur_s = ff.findtext(".//videoPlayDuration") or "0"
    try:
        dur = int(float(dur_s))
    except Exception:
        dur = 0
    return {"author": author, "desc": desc, "duration": dur}


def parse_merged_messages(raw_xml):
    root = parse_xml_safe(raw_xml)
    title = "合并转发的聊天记录"
    desc = ""
    items = []
    if root is not None:
        title = clean_text(root.findtext(".//appmsg/title") or title)
        desc = clean_text(root.findtext(".//appmsg/des") or "")
        rec_txt = root.findtext(".//recorditem")
        if rec_txt:
            rec_root = parse_xml_safe(rec_txt)
            if rec_root is not None:
                for di in rec_root.findall(".//datalist/dataitem"):
                    sname = clean_text(di.findtext("sourcename") or "")
                    stime = clean_text(di.findtext("sourcetime") or "")
                    dtype = di.attrib.get("datatype", "")
                    ddesc = clean_text(di.findtext("datadesc") or "")
                    ltitle = clean_text(di.findtext(".//weburlitem/title") or "")
                    lurl = unesc(di.findtext("link") or di.findtext("streamweburl") or "")
                    if not ddesc and ltitle:
                        ddesc = f"[链接] {ltitle}"
                    if not ddesc and dtype == "2":
                        ddesc = "[图片]"
                    elif not ddesc and dtype == "4":
                        ddesc = "[视频]"
                    elif not ddesc and dtype == "8":
                        ddesc = f"[文件] {clean_text(di.findtext('datatitle') or '')}"
                    items.append({
                        "sender": sname,
                        "time": stime,
                        "text": ddesc[:600],
                        "link_title": ltitle,
                        "link_url": lurl if lurl.startswith("http") else "",
                    })
    return {"title": title, "desc": desc[:500], "items": items[:50]}


def parse_announcement(raw_xml):
    root = parse_xml_safe(raw_xml)
    if root is None:
        return ""
    ta = root.findtext(".//textannouncement")
    if ta:
        return clean_text(ta)
    ann = root.findtext(".//announcement")
    if ann:
        aroot = parse_xml_safe(ann)
        if aroot is not None:
            descs = [clean_text(x.text) for x in aroot.findall(".//datadesc") if x.text]
            if descs:
                return "\n".join(descs)
    return ""


def parse_quote_ref_sid(raw_xml):
    root = parse_xml_safe(raw_xml)
    if root is None:
        return ""
    return (root.findtext(".//refermsg/svrid") or "").strip()


def clean_refer_content(refer_content, refer_type):
    if not refer_content:
        return ""
    if "<msg>" in refer_content or "<appmsg" in refer_content:
        r = parse_xml_safe(refer_content)
        if r is not None:
            t = r.findtext(".//appmsg/title")
            if t:
                return clean_text(t)
        return "[引用富文本消息]"
    if refer_type == 3:
        return "[图片]"
    if refer_type == 43:
        return "[视频]"
    if refer_type == 47:
        return "[表情]"
    return clean_text(refer_content)[:280]


def process_image_task(args):
    src_path, key = args
    ext = os.path.splitext(src_path)[1].lower()
    if ext == ".gif":
        dst_full = os.path.join(IMG_FULL_DIR, f"{key}.gif")
        dst_thumb = os.path.join(IMG_THUMB_DIR, f"{key}.webp")
        if os.path.exists(dst_full) and os.path.exists(dst_thumb) and os.path.getsize(dst_full) > 0:
            try:
                with Image.open(dst_full) as im:
                    w, h = im.size
                return key, {
                    "full": f"media/images/{key}.gif",
                    "thumb": f"media/thumbs/{key}.webp",
                    "w": w, "h": h, "animated": True
                }
            except Exception:
                pass
    else:
        dst_full = os.path.join(IMG_FULL_DIR, f"{key}.webp")
        dst_thumb = os.path.join(IMG_THUMB_DIR, f"{key}.webp")
        if os.path.exists(dst_full) and os.path.exists(dst_thumb) and os.path.getsize(dst_full) > 0:
            try:
                with Image.open(dst_full) as im:
                    fw, fh = im.size
                return key, {
                    "full": f"media/images/{key}.webp",
                    "thumb": f"media/thumbs/{key}.webp",
                    "w": fw, "h": fh, "animated": False
                }
            except Exception:
                pass
    if not os.path.exists(src_path):
        return key, None

    if ext == ".gif":
        dst_full = os.path.join(IMG_FULL_DIR, f"{key}.gif")
        dst_thumb = os.path.join(IMG_THUMB_DIR, f"{key}.webp")
        try:
            shutil.copy2(src_path, dst_full)
            with Image.open(src_path) as im:
                w, h = im.size
                frame = im.convert("RGB")
                tw = min(400, w)
                th = max(1, int(h * tw / max(1, w)))
                frame.resize((tw, th), Image.Resampling.LANCZOS).save(dst_thumb, "WEBP", quality=75, method=4)
            return key, {
                "full": f"media/images/{key}.gif",
                "thumb": f"media/thumbs/{key}.webp",
                "w": w, "h": h, "animated": True
            }
        except Exception:
            return key, None

    dst_full = os.path.join(IMG_FULL_DIR, f"{key}.webp")
    dst_thumb = os.path.join(IMG_THUMB_DIR, f"{key}.webp")
    try:
        with Image.open(src_path) as im:
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGBA" if "transparency" in im.info else "RGB")
            w, h = im.size
            # Full image: cap max dimension at 1600px (keep long screenshots readable up to 4800px tall!)
            max_w = 1440
            if w > max_w:
                nh = max(1, int(h * max_w / w))
                im_full = im.resize((max_w, nh), Image.Resampling.LANCZOS)
            else:
                im_full = im
            # Cap extreme height only if > 6000
            fw, fh = im_full.size
            if fh > 6000:
                scale = 6000 / fh
                im_full = im_full.resize((max(1, int(fw * scale)), 6000), Image.Resampling.LANCZOS)
                fw, fh = im_full.size
            im_full.save(dst_full, "WEBP", quality=80, method=4)

            # Thumb: max width 380px, max height 520px
            tw = min(380, w)
            th = max(1, int(h * tw / max(1, w)))
            if th > 520:
                crop_h = int(w * (520 / 380))
                im_crop = im.crop((0, 0, w, min(h, crop_h)))
                im_thumb = im_crop.resize((380, 520), Image.Resampling.LANCZOS)
            else:
                im_thumb = im.resize((tw, th), Image.Resampling.LANCZOS)
            im_thumb.save(dst_thumb, "WEBP", quality=72, method=4)
            return key, {
                "full": f"media/images/{key}.webp",
                "thumb": f"media/thumbs/{key}.webp",
                "w": fw, "h": fh, "animated": False
            }
    except Exception:
        # Fallback copy original
        dst_fb = os.path.join(IMG_FULL_DIR, f"{key}{ext}")
        try:
            shutil.copy2(src_path, dst_fb)
            return key, {
                "full": f"media/images/{key}{ext}",
                "thumb": f"media/images/{key}{ext}",
                "w": 0, "h": 0, "animated": False
            }
        except Exception:
            return key, None


def process_video(src_path, key):
    dst_vid = os.path.join(VID_DIR, f"{key}.mp4")
    dst_poster = os.path.join(VID_POSTER_DIR, f"{key}.webp")
    if os.path.exists(dst_vid) and os.path.getsize(dst_vid) > 0:
        return {
            "full": f"media/videos/{key}.mp4",
            "poster": f"media/posters/{key}.webp" if os.path.exists(dst_poster) else "",
            "size": os.path.getsize(dst_vid),
            "available": True
        }
    if not os.path.exists(src_path):
        return None
    shutil.copy2(src_path, dst_vid)
    # Extract poster frame via ffmpeg
    poster_rel = ""
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", dst_vid, "-ss", "00:00:00.5", "-vframes", "1", "-vf", "scale=480:-1", dst_poster],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15
        )
        if os.path.exists(dst_poster):
            poster_rel = f"media/posters/{key}.webp"
    except Exception:
        pass
    return {
        "full": f"media/videos/{key}.mp4",
        "poster": poster_rel,
        "size": os.path.getsize(dst_vid),
        "available": True
    }


def main():
    print("Loading raw JSON & members...")
    with open(RAW_JSON, "r", encoding="utf-8") as f:
        raw_data = json.load(f)
    with open(MEMBERS_JSON, "r", encoding="utf-8") as f:
        members_data = json.load(f)

    # ALWAYS use public WeChat nick_name, NEVER private remark/display_name
    member_map = {}
    remark_pairs = dict(HISTORICAL_REMARK_ALIASES)
    owner_nick = "夙愿"
    for mem in members_data.get("members", []):
        u = mem.get("username", "")
        nick = (mem.get("nick_name") or "").strip()
        rem = (mem.get("remark") or "").strip()
        if u and nick:
            member_map[u] = nick
        if mem.get("is_owner") and nick:
            owner_nick = nick
        if rem and nick and rem != nick:
            remark_pairs[rem] = nick
    remark_replacements = sorted(remark_pairs.items(), key=lambda kv: -len(kv[0]))

    items = raw_data["items"]
    print(f"Loaded {len(items)} messages, {len(member_map)} member names.")

    # Step 1: Collect unique image media files to convert in parallel
    img_tasks = {}
    for m in items:
        c = m.get("content")
        mfiles = m.get("media_files") or []
        if isinstance(c, dict) and "Image" in c and mfiles:
            rel = mfiles[0]
            src = os.path.join(RAW_EXPORT, rel)
            key = os.path.splitext(os.path.basename(rel))[0]
            if key not in img_tasks:
                img_tasks[key] = src

    print(f"Optimizing {len(img_tasks)} unique images into WebP (full + thumbs) using multiprocessing...")
    img_results = {}
    with concurrent.futures.ProcessPoolExecutor(max_workers=os.cpu_count() or 8) as ex:
        for key, res in ex.map(process_image_task, [(src, k) for k, src in img_tasks.items()]):
            if res:
                img_results[key] = res
    print(f"Optimized {len(img_results)} images.")

    # Step 2: Copy/process videos, voices, files
    vid_cache = {}
    voice_cache = {}
    file_cache = {}

    months_msgs = defaultdict(list)
    all_links = {}  # url -> record
    gallery_images = []
    gallery_videos = []
    gallery_channels = []
    gallery_files = []
    gallery_voices = []
    announcements = []

    daily_counts = Counter()
    hourly_counts = Counter()
    monthly_counts = Counter()
    type_counts = Counter()
    sender_counts = Counter()
    sender_details = defaultdict(lambda: Counter())

    # Pre-scan for context snippets around media
    for idx, m in enumerate(items):
        ct = m.get("create_time", 0)
        dt_obj = datetime.fromtimestamp(ct, TZ)
        month = dt_obj.strftime("%Y-%m")
        date_str = dt_obj.strftime("%Y-%m-%d")
        dt_str = dt_obj.strftime("%Y-%m-%d %H:%M:%S")
        hour = str(dt_obj.hour)

        sender_raw = m.get("sender") or ""
        sender = clean_name(m.get("sender_display_name") or "", sender_raw, member_map, remark_replacements)
        sid = str(m.get("server_id") or "")
        mfiles = m.get("media_files") or []

        c = m.get("content")
        kind = next(iter(c.keys())) if isinstance(c, dict) else str(c)

        daily_counts[date_str] += 1
        hourly_counts[hour] += 1
        monthly_counts[month] += 1

        rec = {
            "id": idx + 1,
            "sid": sid,
            "ts": ct,
            "dt": dt_str,
            "date": date_str,
            "sender": sender,
            "type": "text",
            "text": "",
        }

        if kind == "Text":
            rec["type"] = "text"
            txt = clean_text(c["Text"])
            rec["text"] = txt
            urls = extract_urls(txt)
            if urls:
                rec["urls"] = urls
                for u in urls:
                    dom, cat = classify_domain(u)
                    if u not in all_links:
                        all_links[u] = {
                            "url": u, "title": "", "desc": txt[:180],
                            "domain": dom, "category": cat,
                            "sender": sender, "dt": dt_str, "month": month,
                            "count": 1, "source": "文本分享", "msg_id": idx + 1
                        }
                    else:
                        all_links[u]["count"] += 1

        elif kind == "Quote":
            q = c["Quote"]
            rec["type"] = "quote"
            rtxt = clean_text(q.get("reply_text") or "")
            rec["text"] = rtxt
            rec["quote"] = {
                "sender": clean_text(replace_remarks(q.get("refer_sender") or "", remark_replacements)),
                "text": clean_refer_content(q.get("refer_content") or "", q.get("refer_type")),
                "ref_sid": parse_quote_ref_sid(q.get("raw_xml") or "")
            }
            urls = extract_urls(rtxt)
            if urls:
                rec["urls"] = urls
                for u in urls:
                    dom, cat = classify_domain(u)
                    if u not in all_links:
                        all_links[u] = {
                            "url": u, "title": "", "desc": rtxt[:180],
                            "domain": dom, "category": cat,
                            "sender": sender, "dt": dt_str, "month": month,
                            "count": 1, "source": "引用回复", "msg_id": idx + 1
                        }
                    else:
                        all_links[u]["count"] += 1

        elif kind == "Image":
            rec["type"] = "image"
            if mfiles:
                key = os.path.splitext(os.path.basename(mfiles[0]))[0]
                info = img_results.get(key)
                if info:
                    rec["media"] = info
                    gallery_images.append({
                        "id": idx + 1, "month": month, "dt": dt_str, "date": date_str,
                        "sender": sender, **info
                    })

        elif kind == "Link":
            lk = c["Link"]
            rec["type"] = "link"
            title = clean_text(lk.get("title") or "")
            desc = clean_text(lk.get("des") or "")
            url = unesc(lk.get("url") or "")
            dom, cat = classify_domain(url)
            rec["text"] = title
            rec["link"] = {"title": title, "desc": desc[:260], "url": url, "domain": dom, "category": cat}
            if url and url.startswith("http"):
                if url not in all_links:
                    all_links[url] = {
                        "url": url, "title": title, "desc": desc[:240],
                        "domain": dom, "category": cat,
                        "sender": sender, "dt": dt_str, "month": month,
                        "count": 1, "source": "链接卡片", "msg_id": idx + 1
                    }
                else:
                    all_links[url]["count"] += 1
                    if title and not all_links[url]["title"]:
                        all_links[url]["title"] = title

        elif kind == "Video":
            rec["type"] = "video"
            vmd5 = (c["Video"].get("md5") or "") if isinstance(c["Video"], dict) else ""
            if mfiles:
                src = os.path.join(RAW_EXPORT, mfiles[0])
                key = os.path.splitext(os.path.basename(mfiles[0]))[0]
                if key not in vid_cache:
                    vid_cache[key] = process_video(src, key)
                vinfo = vid_cache[key]
                if vinfo:
                    rec["media"] = vinfo
                    gallery_videos.append({
                        "id": idx + 1, "month": month, "dt": dt_str, "sender": sender, **vinfo
                    })
                else:
                    rec["media"] = {"available": False}
                    gallery_videos.append({
                        "id": idx + 1, "month": month, "dt": dt_str, "sender": sender, "available": False
                    })
            else:
                rec["media"] = {"available": False}
                gallery_videos.append({
                    "id": idx + 1, "month": month, "dt": dt_str, "sender": sender, "available": False
                })

        elif kind == "ChannelVideo":
            rec["type"] = "channel_video"
            cv = parse_channel_video(c["ChannelVideo"].get("raw_xml") or "")
            rec["channel"] = cv
            rec["text"] = f"视频号 · {cv['author']}：{cv['desc'][:140]}"
            gallery_channels.append({
                "id": idx + 1, "month": month, "dt": dt_str, "sender": sender, **cv
            })

        elif kind == "File":
            fi = c["File"]
            rec["type"] = "file"
            fname = clean_text(fi.get("title") or "未命名文件")
            fext = (fi.get("file_ext") or os.path.splitext(fname)[1].lstrip(".")).lower()
            fsize = fi.get("file_size") or 0
            rec["text"] = fname
            fmedia = {"name": fname, "ext": fext, "size": fsize, "available": False, "url": ""}
            if mfiles:
                src = os.path.join(RAW_EXPORT, mfiles[0])
                if os.path.exists(src):
                    base_fn = os.path.basename(mfiles[0])
                    if base_fn not in file_cache:
                        dst = os.path.join(FILES_DIR, base_fn)
                        if not os.path.exists(dst):
                            shutil.copy2(src, dst)
                        file_cache[base_fn] = f"media/files/{base_fn}"
                    fmedia["available"] = True
                    fmedia["url"] = file_cache[base_fn]
                    fmedia["size"] = os.path.getsize(src)
            rec["media"] = fmedia
            gallery_files.append({
                "id": idx + 1, "month": month, "dt": dt_str, "sender": sender, **fmedia
            })

        elif kind == "MergedMessages":
            rec["type"] = "merged"
            mm = parse_merged_messages(c["MergedMessages"].get("raw_xml") or "")
            rec["merged"] = mm
            rec["text"] = f"{mm['title']}（含 {len(mm['items'])} 条记录）"
            for sub in mm["items"]:
                if sub.get("link_url"):
                    u = sub["link_url"]
                    dom, cat = classify_domain(u)
                    if u not in all_links:
                        all_links[u] = {
                            "url": u, "title": sub.get("link_title") or "",
                            "desc": sub.get("text") or "",
                            "domain": dom, "category": cat,
                            "sender": sender, "dt": dt_str, "month": month,
                            "count": 1, "source": "合并聊天记录", "msg_id": idx + 1
                        }
                    else:
                        all_links[u]["count"] += 1

        elif kind == "Voice":
            rec["type"] = "voice"
            rec["text"] = "[语音消息]"
            if mfiles:
                src = os.path.join(RAW_EXPORT, mfiles[0])
                if os.path.exists(src):
                    bfn = os.path.basename(mfiles[0])
                    if bfn not in voice_cache:
                        vdst = os.path.join(VOICE_DIR, bfn)
                        if not os.path.exists(vdst):
                            shutil.copy2(src, vdst)
                        voice_cache[bfn] = f"media/voices/{bfn}"
                    rec["media"] = {"url": voice_cache[bfn], "available": True}
                    gallery_voices.append({
                        "id": idx + 1, "month": month, "dt": dt_str, "sender": sender,
                        "url": voice_cache[bfn]
                    })

        elif kind == "AppGeneric":
            ann_txt = parse_announcement(c["AppGeneric"].get("raw_xml") or "")
            if ann_txt:
                rec["type"] = "announcement"
                rec["text"] = ann_txt
                announcements.append({"id": idx + 1, "dt": dt_str, "month": month, "sender": sender, "text": ann_txt})
            else:
                rec["type"] = "system"
                rec["text"] = clean_text(c["AppGeneric"].get("title") or "[群应用消息]")

        elif kind == "MiniProgram":
            mp = c["MiniProgram"]
            rec["type"] = "miniprogram"
            rec["text"] = clean_text(mp.get("title") or "[小程序]")

        elif kind == "Pat":
            rec["type"] = "pat"
            rec["sender"] = ""
            rec["text"] = parse_pat_msg(c["Pat"].get("raw_xml") or "", member_map, remark_replacements)

        elif kind == "System":
            rec["type"] = "system"
            rec["sender"] = ""
            rec["text"] = parse_system_msg(c["System"], member_map, remark_replacements)

        elif kind == "Transfer":
            tr = c["Transfer"]
            rec["type"] = "transfer"
            amt = tr.get("amount_desc") or ""
            sub = tr.get("pay_sub_type")
            action = "已收款" if sub == 3 else ("发起续费/转账" if sub == 1 else "转账状态更新")
            rec["text"] = f"[微信转账 · {action}] {amt}".strip()

        elif kind == "RedEnvelope":
            rec["type"] = "red_envelope"
            rec["text"] = "[微信红包]"

        elif kind == "Emoji":
            rec["type"] = "emoji"
            rec["text"] = "[动画表情]"

        else:
            rec["type"] = "other"
            rec["text"] = clean_text(m.get("snippet") or f"[{kind}]")

        type_counts[rec["type"]] += 1
        if rec["sender"] and rec["type"] not in ("system", "pat"):
            sender_counts[rec["sender"]] += 1
            sender_details[rec["sender"]][rec["type"]] += 1

        months_msgs[month].append(rec)

    # Attach brief nearby text context to gallery images & videos
    flat_by_id = {}
    for mo, mlist in months_msgs.items():
        for i, rec in enumerate(mlist):
            flat_by_id[rec["id"]] = (mlist, i)

    for g in gallery_images:
        mlist, i = flat_by_id[g["id"]]
        ctx = []
        for j in range(max(0, i - 2), min(len(mlist), i + 3)):
            if j == i:
                continue
            r = mlist[j]
            if r["type"] in ("text", "quote") and r["text"]:
                ctx.append(f"{r['sender']}: {r['text'][:90]}")
        g["context"] = " | ".join(ctx[:2])

    for g in gallery_videos:
        mlist, i = flat_by_id[g["id"]]
        ctx = []
        for j in range(max(0, i - 2), min(len(mlist), i + 3)):
            if j == i:
                continue
            r = mlist[j]
            if r["type"] in ("text", "quote") and r["text"]:
                ctx.append(f"{r['sender']}: {r['text'][:90]}")
        g["context"] = " | ".join(ctx[:2])

    # Write per-month JSON shards
    month_summary = []
    for mo in sorted(months_msgs.keys()):
        mlist = months_msgs[mo]
        out_p = os.path.join(MONTHS_DIR, f"{mo}.json")
        with open(out_p, "w", encoding="utf-8") as f:
            json.dump(mlist, f, ensure_ascii=False, separators=(",", ":"))
        mo_types = Counter(r["type"] for r in mlist)
        mo_senders = Counter(r["sender"] for r in mlist if r["sender"] and r["type"] not in ("system", "pat"))
        month_summary.append({
            "month": mo,
            "total": len(mlist),
            "text": mo_types["text"] + mo_types["quote"],
            "images": mo_types["image"],
            "links": mo_types["link"],
            "videos": mo_types["video"] + mo_types["channel_video"],
            "files": mo_types["file"],
            "active_speakers": len(mo_senders),
            "top_speakers": [{"name": k, "count": v} for k, v in mo_senders.most_common(5)],
            "file_size_kb": round(os.path.getsize(out_p) / 1024, 1)
        })

    # Write links.json
    links_list = sorted(all_links.values(), key=lambda x: (x["dt"]), reverse=True)
    with open(os.path.join(DATA_DIR, "links.json"), "w", encoding="utf-8") as f:
        json.dump(links_list, f, ensure_ascii=False, separators=(",", ":"))

    # Write gallery.json
    gallery_data = {
        "images": gallery_images,
        "videos": gallery_videos,
        "channels": gallery_channels,
        "files": gallery_files,
        "voices": gallery_voices,
    }
    with open(os.path.join(DATA_DIR, "gallery.json"), "w", encoding="utf-8") as f:
        json.dump(gallery_data, f, ensure_ascii=False, separators=(",", ":"))

    # Top speakers leaderboard (top 60)
    top_speakers = []
    for name, cnt in sender_counts.most_common(60):
        det = sender_details[name]
        top_speakers.append({
            "name": name,
            "total": cnt,
            "text": det["text"],
            "quote": det["quote"],
            "image": det["image"],
            "link": det["link"],
            "video": det["video"] + det["channel_video"],
            "file": det["file"],
            "merged": det["merged"],
        })

    # Write meta.json
    meta = {
        "group_name": "【续费中】夙愿的AI实验室2026",
        "owner": owner_nick,
        "member_count": members_data.get("member_count", 411),
        "latest_announcement": members_data.get("announcement", ""),
        "announcements": announcements,
        "date_range": {
            "start": months_msgs[sorted(months_msgs)[0]][0]["dt"],
            "end": months_msgs[sorted(months_msgs)[-1]][-1]["dt"],
        },
        "totals": {
            "messages": len(items),
            "unique_speakers": len(sender_counts),
            "images": len(gallery_images),
            "videos_total": len(gallery_videos),
            "videos_playable": sum(1 for v in gallery_videos if v.get("available")),
            "channel_videos": len(gallery_channels),
            "files_total": len(gallery_files),
            "files_downloadable": sum(1 for x in gallery_files if x.get("available")),
            "voices": len(gallery_voices),
            "links_unique": len(links_list),
            "merged_records": type_counts["merged"],
            "quotes": type_counts["quote"],
            "pats": type_counts["pat"],
            "transfers": type_counts["transfer"],
        },
        "type_counts": dict(type_counts),
        "months": month_summary,
        "daily": dict(sorted(daily_counts.items())),
        "hourly": {str(h): hourly_counts.get(str(h), 0) for h in range(24)},
        "top_speakers": top_speakers,
    }
    with open(os.path.join(DATA_DIR, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    # Write condensed monthly digests for parallel AI subagent deep synthesis
    for mo in sorted(months_msgs.keys()):
        mlist = months_msgs[mo]
        lines = [f"# {mo} 月群聊精华素材（共 {len(mlist)} 条消息）\n"]
        # Top speakers this month
        ms = Counter(r["sender"] for r in mlist if r["sender"] and r["type"] not in ("system", "pat"))
        lines.append("## 本月活跃榜 Top 10\n" + ", ".join(f"{k}({v})" for k, v in ms.most_common(10)) + "\n")
        # Links this month
        mo_links = [x for x in links_list if x["month"] == mo]
        if mo_links:
            lines.append(f"## 本月分享链接 ({len(mo_links)} 条)")
            for x in mo_links[:80]:
                t = x["title"] or x["desc"][:60]
                lines.append(f"- [{x['category']}] {t} | {x['url']} (by {x['sender']}, {x['dt'][:10]})")
            lines.append("")
        # Files & Channel videos & Announcements & Merged records
        specials = [r for r in mlist if r["type"] in ("file", "channel_video", "announcement", "merged")]
        if specials:
            lines.append(f"## 本月文件/视频号/公告/合并转发 ({len(specials)} 条)")
            for r in specials:
                lines.append(f"- [{r['dt'][:16]}] ({r['type']}) {r['sender']}: {r['text'][:200]}")
            lines.append("")
        # Substantive text & quote messages (prioritize owner + longer messages + high-signal discussions)
        lines.append("## 本月核心对话摘录（按时间顺序，保留长文与高信息密度发言）")
        char_budget = 55000
        used = 0
        for r in mlist:
            if r["type"] not in ("text", "quote"):
                continue
            txt = r["text"].strip()
            if not txt:
                continue
            is_owner = "夙愿" in r["sender"]
            # Keep owner messages >= 12 chars, or member messages >= 28 chars, or quotes >= 18 chars
            if is_owner and len(txt) >= 10:
                keep = True
            elif r["type"] == "quote" and len(txt) >= 18:
                keep = True
            elif len(txt) >= 28:
                keep = True
            else:
                keep = False
            if not keep:
                continue
            qpart = ""
            if r["type"] == "quote" and r.get("quote", {}).get("text"):
                qpart = f" [回复 {r['quote']['sender']}: {r['quote']['text'][:50]}]"
            line = f"[{r['dt'][5:16]}] {r['sender']}{qpart}: {txt[:320]}"
            if used + len(line) > char_budget:
                # Still keep owner long messages even after budget if < 75000
                if not (is_owner and len(txt) >= 40 and used < 75000):
                    continue
            lines.append(line)
            used += len(line)
        with open(os.path.join(DIGEST_DIR, f"{mo}.md"), "w", encoding="utf-8") as f:
            f.write("\n".join(lines))

    print("\n=== DONE! Summary ===")
    print(json.dumps(meta["totals"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
