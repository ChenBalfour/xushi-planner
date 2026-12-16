from urllib.parse import urljoin, urlsplit
from bs4 import BeautifulSoup, Tag

_FILE_EXT = ('.pdf', '.xlsx', '.csv', '.txt', '.pptx', '.docx', '.md', '.zip', '.ipynb')
_ACTION = ('grade', 'assignment', 'submit', 'view/grade', 'forum', 'discussion', 'tool', 'contentwrapper')


def _clean(node):
    if node is None:
        return ''
    for t in node.find_all(['script', 'style']):
        t.decompose()
    for br in node.find_all('br'):
        br.replace_with('\n')
    for blk in node.find_all(['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']):
        blk.insert_after('\n')
    lines = [ln.strip() for ln in node.get_text().splitlines()]
    return '\n'.join(ln for ln in lines if ln)


def _is_login(soup):
    for f in soup.find_all('form'):
        if f.find('input', {'type': 'password'}) or f.find('input', {'name': 'password'}):
            return True
    return bool(soup.select_one('input[type=password], form#login, form[action*="/login/"]'))


def _is_file(a):
    href = (a.get('href') or '').strip()
    if not href or href.startswith('#') or href.lower().startswith('javascript:'):
        return False
    low = href.lower()
    if 'bbcswebdav' in low or 'xid-' in low:
        return True
    if any(x in low for x in _ACTION) and '/webapps/' in low:
        return False
    if a.has_attr('download') or a.find_parent(class_='attachments'):
        return True
    return low.split('?')[0].split('#')[0].endswith(_FILE_EXT)


def _files(scope, base):
    out, seen = [], set()
    for a in scope.find_all('a', href=True):
        if not _is_file(a):
            continue
        href = urljoin(base, a['href'].strip())
        if href in seen:
            continue
        seen.add(href)
        label = a.get_text(' ', strip=True) or a.get('title', '').strip() or urlsplit(href).path.rsplit('/', 1)[-1]
        out.append({'label': label, 'href': href})
    return out


def _entry(li, base):
    eid = (li.get('id') or '').strip()
    title_node = (li.select_one('.item h3') or li.select_one('h3') or
                  li.select_one('.announcementTitle') or li.select_one('.item-title'))
    title = title_node.get_text(' ', strip=True) if title_node else ''
    date_node = (li.select_one('.date') or li.select_one('.announcementInfo time') or
                 li.select_one('.announcementInfo') or li.select_one('time'))
    published = date_node.get_text(' ', strip=True) if date_node else ''
    body_node = (li.select_one('.announcementBody') or li.select_one('.details .vtbegenerated') or
                 li.select_one('.vtbegenerated') or li.select_one('.details'))
    body = _clean(body_node)
    return {'id': eid, 'title': title, 'published': published, 'body': body,
            'files': _files(li, base)}


def parse_page(data: bytes, url: str) -> dict:
    res = {'login': False, 'links': [], 'entries': [], 'warnings': []}
    if not data or not data.strip():
        res['warnings'].append('页面内容为空')
        return res
    soup = BeautifulSoup(data, 'html.parser', from_encoding='utf-8')
    if _is_login(soup):
        res['login'] = True
        res['warnings'].append('检测到登录表单，需要认证')
        return res
    links, seen = [], set()

    def add(href):
        if not href or href.startswith('#') or href.lower().startswith('javascript:'):
            return
        full = urljoin(url, href.strip())
        if full not in seen:
            seen.add(full)
            links.append(full)

    for a in soup.select('#courseMenuPalette_contents a[href], .courseMenu a[href]'):
        add(a['href'])
    for a in soup.select('a[href]'):
        low = (a.get('href') or '').lower()
        rel = ' '.join(a.get('rel') or []).lower()
        txt = a.get_text(' ', strip=True).lower()
        if 'next' in rel.split() or (txt.isdecimal() or 'next' in txt or '下一页' in txt) and 'page' in low:
            add(a['href'])
        elif any(k in low for k in ('announcement', 'contentlist', 'folder', 'listcontent')) or \
                any(k in txt for k in ('announcement', 'folder', 'content')):
            add(a['href'])
        elif low.split('?')[0].rstrip('/').split('/')[-1].isdigit():
            add(a['href'])

    items, seen_ids = [], set()
    for li in soup.select('ul#announcementList > li, .announcement, ul#content_listContainer > li, li.liItem'):
        if not isinstance(li, Tag):
            continue
        key = li.get('id') or id(li)
        if key in seen_ids:
            continue
        seen_ids.add(key)
        if any(id(parent) in seen_ids or parent.get("id") in seen_ids for parent in li.parents):
            continue
        e = _entry(li, url)
        if not e['title'] and not e['body'] and not e['files']:
            continue
        items.append(e)
    res['entries'] = items
    res['links'] = links
    if not items and not links:
        res['warnings'].append('未识别到公告、内容或链接，页面结构可能不受支持')
    elif not items:
        res['warnings'].append('未识别到公告或内容条目')
    return res


def wrapper_link(data: bytes, url: str) -> str:
    if not data:
        return ''
    soup = BeautifulSoup(data, 'html.parser', from_encoding='utf-8')
    for a in soup.find_all('a', href=True):
        if 'download the file now' in a.get_text(' ', strip=True).lower():
            return urljoin(url, a['href'].strip())
    return ''
