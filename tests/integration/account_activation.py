"""V26 upgrade and activation checks on the isolated cleanup-v6 fixture."""
from argparse import ArgumentParser, Namespace
from concurrent.futures import ThreadPoolExecutor
import json
import secrets
import subprocess

from api_p1 import Suite


def run(args):
    q=[args.compose_wrapper]
    config=json.loads(subprocess.check_output(q+["config","--format","json"],text=True))
    assert config["name"]=="studenthub-cleanup-v6-qa"
    assert config["services"]["postgres"]["environment"]["POSTGRES_DB"]=="studenthub_quick_demo"
    assert config["services"]["backend"]["environment"]["CONTROLLED_DIRECTORY_PASSWORDS"]=="true"

    def sql(statement):
        return subprocess.check_output(q+["exec","-T","postgres","psql","-XqAt","-v","ON_ERROR_STOP=1",
            "-U","studenthub","-d","studenthub_quick_demo","-c",statement],text=True).strip()

    def operator(mode, identity, *, password=None, local=False, expected=0):
        command=q+["exec","-T","backend","java","-Dloader.main=vn.edu.uet.booking.DirectoryActivationTool",
                  "-cp","/app/app.jar","org.springframework.boot.loader.launch.PropertiesLauncher",mode,identity]
        if local:
            command.append("--local-default")
        got=subprocess.run(command,input=password+"\n" if password else "",capture_output=True,text=True)
        assert got.returncode==expected,got.stdout+got.stderr
        return got.stdout

    legacy="select md5(string_agg(id||email||role||password_hash||active,',' order by id)) from users where user_code!~'^[0-9]+$' and user_code not like 'GV-%'"
    assert sql(legacy)==args.legacy_digest
    assert sql("select count(*) from users")== "9831"
    assert sql("""select count(*) from source_directory_accounts a join users u on u.id=a.user_id
                  where not directory_login_enabled and active""")=="9824"
    assert sql("select count(*) from auth_sessions s join source_directory_accounts a on a.user_id=s.user_id")=="0"
    assert sql("select count(distinct password_hash) from users u join source_directory_accounts a on a.user_id=u.id")=="1"

    s=Suite(Namespace(base_url=args.base_url,timeout=30))
    s.login_all()
    operator("Status",s.users["student"]["email"],expected=1)
    student="22000000.demo@vnu.edu.vn"
    teacher="qa.teacher52.demo@vnu.edu.vn"

    def login(email,password,expected=200):
        return s.call("POST","/api/auth/login",dict(email=email,password=password),role=None,expected=expected)

    password="Az1!"+secrets.token_urlsafe(28)
    replacement="Bz2!"+secrets.token_urlsafe(28)
    login(student,"22000000",401)
    assert "login=LOCKED" in operator("Status","22000000")
    assert "login=ENABLED" in operator("Activate","22000000",password=password)
    login(student,"22000000",401)
    token=login(student,password)["token"]
    s.tokens["source"]=token
    assert s.call("GET","/api/auth/me",role="source")["role"]=="STUDENT"

    with ThreadPoolExecutor(max_workers=6) as pool:
        def wrong(_):
            return s.call("POST","/api/auth/login",dict(email=student,password="qa-incorrect"),
                          role=None,expected=(401,429))["code"]
        codes=list(pool.map(wrong,range(6)))
    assert codes.count("INVALID_CREDENTIALS")==5 and codes.count("LOGIN_RATE_LIMIT")==1
    login(student,password,429)
    sql("update users set login_failure_window_started_at=now()-interval '16 minutes' where user_code='22000000'")
    s.tokens["source"]=login(student,password)["token"]
    assert "login=LOCKED" in operator("Lock",student)
    s.reject("GET","/api/auth/me",role="source",statuses=(401,))
    login(student,password,401)
    assert "login=LOCKED" in operator("ResetPassword",student,password=replacement)
    login(student,replacement,401)
    assert "login=ENABLED" in operator("Activate",student,password=replacement)
    login(student,password,401)
    s.tokens["source"]=login(student,replacement)["token"]
    operator("ResetPassword",student,local=True)
    s.reject("GET","/api/auth/me",role="source",statuses=(401,))
    login(student,"22000000")
    assert "controlled_password=true" in operator("Activate",teacher,local=True)
    login(teacher,"qa.teacher52@",401)
    assert login(teacher,"qa.teacher52")["user"]["role"]=="ADVISOR"
    assert sql(legacy)==args.legacy_digest
    print("PASS V26 locks 9824 and revokes old sessions; 7 legacy accounts preserved; activation, parallel limit, reset and local credentials.")


if __name__=="__main__":
    p=ArgumentParser()
    p.add_argument("--compose-wrapper",required=True)
    p.add_argument("--base-url",default="http://localhost:18403")
    p.add_argument("--legacy-digest",required=True)
    run(p.parse_args())
