const db = require("./../db");
const { SmsAero, SmsAeroError, SmsAeroHTTPError } = require("smsaero");
const getFunAddTextComment = require("./commonFunctions").getFunAddTextComment;

const {
  loginForSMS,
  keyForSMS,
  deleteSmsTime,
  smsCodeNumberOfCharacters,
} = require("./../config");

module.exports = {
  generator: (req, res, next, telephoneId, telephoneNumber, app) => {
    const addTextComment = getFunAddTextComment(app);
    const telephoneSerialNumber = req.body?.serialNumberOfPhone ?? "unknown";
    // const smsCode = Number(String(Math.floor(Math.random() * 9)) + String(Math.floor(Math.random() * 9999)))
    const smsCode = ((x) => {
      let smsCode = "";
      for (let i = 1; i <= x; i++) {
        let y;
        do {
          y = Math.floor(Math.random() * 9);
        } while (y == 0);
        smsCode += String(y);
      }
      return smsCode;
    })(smsCodeNumberOfCharacters);
    const timeLastAttempt = Math.round(((new Date()).getTime())/1000)
    
    db.run(
      "INSERT INTO smscodes (smscode_value, smscode_telephoneSerialNumber, smscode_timeLastAttempt, telephone_id) VALUE (?, ?, FROM_UNIXTIME(?), ?)",
      [smsCode, telephoneSerialNumber, timeLastAttempt, telephoneId],
      (err, insertSmscodesRows) => {
        /* проверка err?.code === "ER_DUP_ENTRY" нужна для того, чтобы исключить создание мусорных user-ов, в случае, когда во время одного запроса к БД, другой запрос успел создать учетную записи. Такое возможно в асинхронном коде  */
        if (err?.code === "ER_DUP_ENTRY") {
          return res.status(200).json({
            result: "ERR",
            description: `For this telephone number the SMS request has already been made -- ${addTextComment("ошибка БД where ER_DUP_ENTRY INSERT INTO smscodes (smscode_value, smscode_telephoneSerialNumber, telephone_id) VALUE (?, ?, ?)")}`,
            responseCode: "0011001",
          });
        }
        console.log(err);
        if (err)
          return res.status(200).json({
            result: "ERR",
            description: `Something went wrong${addTextComment("ошибка БД INSERT INTO smscodes (smscode_value, smscode_telephoneSerialNumber, telephone_id) VALUE (?, ?, ?)")}`,
            responseCode: "0001003",
          });
        setTimeout(
          (telephoneId) => {
            db.run("DELETE FROM smscodes WHERE telephone_id = ?", [
              telephoneId,
            ]);
          },
          deleteSmsTime,
          telephoneId,
        );
        const client = new SmsAero(loginForSMS, keyForSMS);
        client
          .send(
            telephoneNumber,
            `${smsCode} - код для входа в личный кабинет GETaxle`,
          )
          .then((response) => {
            if (app.get("env") === "test")
              throw Error("Testing! That`s how it should be."); // это нужно только тестирования
            setTimeout(() => {
              return db.run(
                "SELECT * FROM owners WHERE user_id = (SELECT user_id FROM telephones WHERE telephone_id = ?)",
                [telephoneId],
                (err, selectRowOwners) => {
                  console.log("in setTimeout");
                  console.log(err, " err");
                  console.log(selectRowOwners, " selectRowOwners");
                  if (err) return;
                  if (selectRowOwners.length) return;
                  const smsCodeNumber = Number(smsCode);
                  console.log(smsCodeNumber, " smsCodeNumber");
                  console.log(smsCode, " smsCode");
                  console.log(telephoneNumber, " telephoneNumber");
                  client
                    .sendTelegram(
                      telephoneNumber,
                      smsCodeNumber,
                      "SMS Aero",
                      `Ваш код ${smsCode}`,
                    )
                    .then((response) => console.log(response))
                    .catch((error) => console.error(error));
                  // client
                  //   .sendTelegram(
                  //     telephoneNumber,
                  //     smsCodeNumber,
                  //     "GetOff",
                  //     `Ваш код ${smsCode}`,
                  //   )
                  //   .then((response) => {
                  //     console.log('response')
                  //     console.log(response);
                  //   })
                  //   .catch((error) => {
                  //     console.log('error')
                  //     console.error(error);
                  //   });
                  // client
                  //   .send(
                  //     telephoneNumber,
                  //     `${smsCode} - 11 код для входа в личный кабинет GETaxle`,
                  //   )
                  //   .then((response) => {
                  //     console.log(response);
                  //   })
                  //   .catch((err) => {
                  //     console.log(err);
                  //   });
                },
              );
            }, 0);
            return res.status(200).json({
              result: "OK",
              description: "SMS is sent",
              responseCode: "0010000",
            });
          })
          .catch((error) => {
            console.error(error);
            return res.status(200).json({
              result: "ERR",
              description: "SMS in not sent. Something went wrong",
              responseCode: "0011000",
            });
          });
      },
    );
  },
};
