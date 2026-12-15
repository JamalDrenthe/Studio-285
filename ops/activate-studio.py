"""Run from an authenticated Cloud Shell checkout. Never changes billing or Google login."""
import json
from pathlib import Path
import subprocess
from urllib.request import Request, urlopen

project = 'jd-studio-285'
root = Path(__file__).resolve().parents[1]
def gcloud(*args):
    return subprocess.check_output(['gcloud', *args, '--project', project], text=True).strip()

def request(url, method='GET', data=None):
    headers = {'Authorization': 'Bearer ' + gcloud('auth', 'print-access-token'),
               'x-goog-user-project': project, 'Content-Type': 'application/json'}
    req = Request(url, method=method, headers=headers,
                  data=json.dumps(data).encode() if data is not None else None)
    with urlopen(req, timeout=30) as response:
        return json.load(response)

def require(condition, reason):
    if not condition:
        raise SystemExit(reason)

def activate():
    require(gcloud('projects','describe',project,'--format=value(projectNumber)') == '52725920094',
            'Check Studio project identity.')
    config = 'https://identitytoolkit.googleapis.com/admin/v2/projects/' + project + '/config'
    domains = ['studio285.jamaldrenthe.com', 'studio.jamaldrenthe.com']
    rules = 'https://firebaserules.googleapis.com/v1/'
    base = 'projects/' + project
    release = base + '/releases/cloud.firestore'
    content = (root/'firestore.rules').read_text()
    previous = request(rules + release)['rulesetName']
    files = request(rules + previous)['source']['files']
    print('Previous ruleset:', previous)
    if len(files) != 1 or files[0]['content'] != content:
        import difflib
        old = '\n'.join(f['content'] for f in files)
        print(''.join(difflib.unified_diff(old.splitlines(True), content.splitlines(True))))
        require(input('Publish reviewed rules to jd-studio-285? [yes] ') == 'yes', 'Cancelled')
        obj = request(rules + base + '/rulesets', 'POST',
                      {'source':{'files':[{'name':'firestore.rules','content':content}]}})
        require(request(rules + release)['rulesetName'] == previous, 'Rules changed concurrently')
        request(rules + release,'PATCH',{'release':{'name':release,'rulesetName':obj['name']}})
    active = request(rules + release)['rulesetName']
    require(request(rules + active)['source']['files'][0]['content'] == content,'Verify rules')
    print('Verified ruleset:', active)
    current = request(config)
    mask, changes = [], {}
    if not current.get('signIn',{}).get('email',{}).get('enabled'):
        mask += ['signIn.email.enabled','signIn.email.passwordRequired']
        changes['signIn'] = {'email':{'enabled':True,'passwordRequired':True}}
    if not set(domains).issubset(current['authorizedDomains']):
        mask.append('authorizedDomains')
        changes['authorizedDomains'] = list(dict.fromkeys(current['authorizedDomains'] + domains))
    if mask:
        request(config + '?updateMask=' + ','.join(mask), 'PATCH', changes)
    checked = request(config)
    require(checked['signIn']['email']['enabled'] and set(domains).issubset(checked['authorizedDomains']),
            'Verify email sign-in and domains')
    print('Verified password provider and both domains.')

if __name__ == '__main__':
    activate()
