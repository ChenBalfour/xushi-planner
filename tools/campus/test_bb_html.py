import unittest
from bb_html import parse_page, wrapper_link


class TestBbHtml(unittest.TestCase):
    def test_login_detection(self):
        html = b'<html><body><form><input type="password" name="pw"></form></body></html>'
        r = parse_page(html, 'https://x.edu/login')
        self.assertTrue(r['login'])
        self.assertTrue(r['warnings'])

    def test_course_menu_and_pagination_links(self):
        html = b'''<html><body>
        <div id="courseMenuPalette_contents"><a href="/course/1">Course 1</a></div>
        <a rel="next" href="/announcements?page=2">Next</a>
        <a href="/announcements?page=3">3</a>
        </body></html>'''
        r = parse_page(html, 'https://x.edu/bb/')
        self.assertFalse(r['login'])
        self.assertIn('https://x.edu/course/1', r['links'])
        self.assertIn('https://x.edu/announcements?page=2', r['links'])
        self.assertIn('https://x.edu/announcements?page=3', r['links'])

    def test_announcement_entry_fields(self):
        html = b'''<html><body>
        <ul id="announcementList">
          <li id="_ann_1">
            <h3 class="announcementTitle">Welcome</h3>
            <div class="announcementInfo"><time>2024-01-02</time></div>
            <div class="announcementBody"><p>Line one</p><p>Line two</p></div>
            <div class="attachments"><a href="/bbcswebdav/xid-9">notes.pdf</a></div>
          </li>
        </ul></body></html>'''
        r = parse_page(html, 'https://x.edu/bb/')
        self.assertEqual(len(r['entries']), 1)
        e = r['entries'][0]
        self.assertEqual(e['id'], '_ann_1')
        self.assertEqual(e['title'], 'Welcome')
        self.assertIn('2024-01-02', e['published'])
        self.assertIn('Line one', e['body'])
        self.assertIn('Line two', e['body'])
        self.assertEqual(e['files'][0]['label'], 'notes.pdf')
        self.assertIn('/bbcswebdav/xid-9', e['files'][0]['href'])

    def test_content_list_and_dedup(self):
        html = b'''<html><body>
        <ul id="content_listContainer">
          <li class="liItem" id="c1"><h3>Folder A</h3>
            <a href="/bbcswebdav/xid-1">data.csv</a></li>
        </ul>
        <li class="liItem" id="c1"><h3>Dup</h3></li>
        </body></html>'''
        r = parse_page(html, 'https://x.edu/bb/')
        ids = [e['id'] for e in r['entries']]
        self.assertEqual(ids.count('c1'), 1)
        self.assertEqual(r['entries'][0]['title'], 'Folder A')

    def test_wrapper_link_and_empty(self):
        html = b'<html><body><a href="/bbcswebdav/xid-5">Download the file now</a></body></html>'
        self.assertEqual(wrapper_link(html, 'https://x.edu/bb/'),
                         'https://x.edu/bbcswebdav/xid-5')
        self.assertEqual(wrapper_link(b'', 'https://x.edu/'), '')
        r = parse_page(b'', 'https://x.edu/')
        self.assertTrue(r['warnings'])


if __name__ == '__main__':
    unittest.main()
