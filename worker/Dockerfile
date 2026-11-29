FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY dist/main.mjs ./main.mjs
EXPOSE 8080
CMD ["node", "main.mjs"]
