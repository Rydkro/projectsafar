FROM python:3.12-slim
RUN pip install --no-cache-dir "pymysql[rsa]==1.1.2" "pymongo==4.14.1"
COPY analytics.py /analytics.py
USER 65532:65532
ENTRYPOINT ["python","-u","/analytics.py"]
