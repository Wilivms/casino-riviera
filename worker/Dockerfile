FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY dist/main.mjs ./main.mjs
EXPOSE 8080
CMD ["node", "main.mjs"]
