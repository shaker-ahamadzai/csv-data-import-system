import "dotenv/config";
import { createApp } from "./app.js";
import { PrismaContactRepository } from "./services/contactRepository.js";

const port = Number(process.env.PORT ?? 3001);
const repository = new PrismaContactRepository(process.env.DATABASE_URL!);
const app = createApp(repository);

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
